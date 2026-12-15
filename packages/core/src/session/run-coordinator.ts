export * as SessionRunCoordinator from "./run-coordinator"

import { Data, Deferred, Effect, Exit, Fiber, FiberSet, Scope } from "effect"

/** Raised when exclusive work finds a session that already has an owner. */
export class BusyError extends Data.TaggedError("SessionRunCoordinator.BusyError") {}

/** Serializes execution for each key while allowing different keys to run concurrently. */
export interface Coordinator<Key, E> {
  /** Snapshots keys with an execution owned by this coordinator. */
  readonly active: Effect.Effect<ReadonlySet<Key>>
  readonly operations: Effect.Effect<ReadonlyMap<Key, string>>
  /** Starts execution while idle or joins the active execution. */
  readonly run: (key: Key) => Effect.Effect<void, E>
  /**
   * Runs exclusive work while idle.
   * An existing owner makes this fail instead of joining that work.
   */
  readonly claim: (key: Key, work: Effect.Effect<void, E>) => Effect.Effect<void, E | BusyError>
  /** Registers one coalesced follow-up after newly recorded work. */
  readonly wake: (key: Key) => Effect.Effect<void>
  /** Stops active execution and waits for its cleanup. */
  readonly interrupt: (key: Key, operationID?: string) => Effect.Effect<void>
}

type Entry<E> = {
  readonly done: Deferred.Deferred<void, E>
  operationID: string
  owner?: Fiber.Fiber<void, never>
  pendingWake: boolean
  stopping: boolean
}

export const make = <Key, E>(options: {
  readonly drain: (key: Key, force: boolean) => Effect.Effect<void, E>
}): Effect.Effect<Coordinator<Key, E>, never, Scope.Scope> =>
  Effect.gen(function* () {
    const active = new Map<Key, Entry<E>>()
    const fork = yield* FiberSet.makeRuntime<never, void, never>()

    const makeEntry = (): Entry<E> => ({
      done: Deferred.makeUnsafe<void, E>(),
      operationID: "",
      pendingWake: false,
      stopping: false,
    })

    const start = (key: Key, entry: Entry<E>, force: boolean, successor = false) => {
      entry.operationID = crypto.randomUUID()
      const ready = Deferred.makeUnsafe<void>()
      const owner = fork(
        (successor ? Effect.yieldNow : Deferred.await(ready)).pipe(
          Effect.andThen(Effect.suspend(() => options.drain(key, force))),
          Effect.onExit((exit) => Effect.sync(() => settle(key, entry, exit))),
          Effect.exit,
          Effect.asVoid,
        ),
      )
      entry.owner = owner
      if (!successor) Deferred.doneUnsafe(ready, Effect.void)
    }

    const settle = (key: Key, entry: Entry<E>, exit: Exit.Exit<void, E>) => {
      if (Exit.isSuccess(exit) && !entry.stopping && entry.pendingWake) {
        entry.pendingWake = false
        start(key, entry, false, true)
        return
      }

      const successor = entry.pendingWake ? makeEntry() : undefined
      if (successor === undefined) active.delete(key)
      else {
        active.set(key, successor)
        start(key, successor, false, true)
      }
      Deferred.doneUnsafe(entry.done, exit)
    }

    const run = (key: Key): Effect.Effect<void, E> =>
      Effect.uninterruptibleMask((restore) => {
        const entry = active.get(key)
        if (entry !== undefined) {
          if (entry.stopping) return restore(Deferred.await(entry.done).pipe(Effect.andThen(run(key))))
          return restore(Deferred.await(entry.done))
        }

        const next = makeEntry()
        active.set(key, next)
        start(key, next, true)
        return restore(Deferred.await(next.done))
      })

    const claim = (key: Key, work: Effect.Effect<void, E>): Effect.Effect<void, E | BusyError> =>
      Effect.uninterruptibleMask((restore): Effect.Effect<void, E | BusyError> => {
        if (active.has(key)) return Effect.fail(new BusyError())
        const next = makeEntry()
        active.set(key, next)
        next.operationID = crypto.randomUUID()
        const ready = Deferred.makeUnsafe<void>()
        const owner = fork(
          Deferred.await(ready).pipe(
            Effect.andThen(restore(work)),
            Effect.onExit((exit) =>
              Effect.sync(() => {
                // The claim waiter is the compact request, not the next turn.
                // A wake starts on a new entry so its failure cannot replace this result.
                if (Exit.isSuccess(exit)) {
                  const successor = next.pendingWake ? makeEntry() : undefined
                  next.pendingWake = false
                  if (successor === undefined) active.delete(key)
                  else {
                    active.set(key, successor)
                    start(key, successor, false, true)
                  }
                  Deferred.doneUnsafe(next.done, Exit.succeed(undefined))
                  return
                }
                settle(key, next, exit)
              }),
            ),
            Effect.exit,
            Effect.asVoid,
          ),
        )
        next.owner = owner
        Deferred.doneUnsafe(ready, Effect.void)
        return restore(Deferred.await(next.done)).pipe(
          Effect.onInterrupt(() => {
            next.stopping = true
            return next.owner ? Fiber.interrupt(next.owner) : Effect.void
          }),
        )
      })

    const wake = (key: Key) =>
      Effect.sync(() => {
        const entry = active.get(key)
        if (entry !== undefined) {
          entry.pendingWake = true
          return
        }

        const next = makeEntry()
        active.set(key, next)
        start(key, next, false)
      })

    const interrupt = (key: Key, operationID?: string): Effect.Effect<void> =>
      Effect.suspend(() => {
        const entry = active.get(key)
        if (entry?.owner === undefined || (operationID !== undefined && entry.operationID !== operationID)) return Effect.void
        entry.stopping = true
        entry.pendingWake = false
        return Fiber.interrupt(entry.owner)
      })

    return {
      active: Effect.sync(() => new Set(active.keys())),
      operations: Effect.sync(() => new Map(Array.from(active, ([key, entry]) => [key, entry.operationID]))),
      run, claim, wake, interrupt,
    }
  })
