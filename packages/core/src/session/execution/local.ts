import { Cause, Effect, Layer } from "effect"
import { LocationServiceMap } from "../../location-service-map"
import { makeGlobalNode } from "../../effect/app-node"
import { SessionRunCoordinator } from "../run-coordinator"
import { SessionRunner } from "../runner"
import { SessionSchema } from "../schema"
import { SessionStore } from "../store"
import { SessionExecution } from "../execution"
import { SessionAdmission } from "../admission"
import { SessionPlacementGuard } from "../placement-guard"

/** Current-process routing for implicit-local Locations. Future remote placement belongs here. */
const layer = Layer.effect(
  SessionExecution.Service,
  Effect.gen(function* () {
    const store = yield* SessionStore.Service
    const locations = yield* LocationServiceMap.Service
    const admission = yield* SessionAdmission.Service
    const placementGuard = yield* SessionPlacementGuard.Service
    const coordinator = yield* SessionRunCoordinator.make<SessionSchema.ID, SessionRunner.RunError>({
      drain: (sessionID: SessionSchema.ID, force) => Effect.acquireUseRelease(
        admission.acquire(sessionID),
        () => Effect.gen(function* () {
          const session = yield* placementGuard.withLock(sessionID, store.get(sessionID))
          if (!session) return yield* Effect.die(`Session not found: ${sessionID}`)
          return yield* SessionRunner.Service.use((runner) => runner.run({ sessionID, force })).pipe(
            Effect.provide(locations.get(session.location)),
            Effect.tapCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.void
                : Effect.logError("Failed to drain Session", cause).pipe(Effect.annotateLogs({ sessionID })),
            ),
          )
        }),
        (lease) => lease.release,
      ),
    })

    return SessionExecution.Service.of({
      active: coordinator.active,
      operations: coordinator.operations,
      interrupt: coordinator.interrupt,
      resume: coordinator.run,
      claim: coordinator.claim,
      wake: coordinator.wake,
    })
  }),
)

export const node = makeGlobalNode({
  service: SessionExecution.Service,
  layer,
  deps: [SessionStore.node, LocationServiceMap.node, SessionAdmission.node, SessionPlacementGuard.node],
})

export * as SessionExecutionLocal from "./local"
