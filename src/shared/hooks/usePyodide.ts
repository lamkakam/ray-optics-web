"use client";
/**
 * React ownership of the singleton Pyodide worker, Comlink proxy, initialization
 * promise, and progress fan-out shared by all hook instances.
 */

import { useState, useEffect, useRef } from "react";
import { proxy as comlinkProxy, wrap } from "comlink";
import type { OpticalModel } from "@/shared/lib/optical-model/model/opticalModel";
import type { FocusingResult } from "@/features/lens-editor/types/focusingResult";
import type {
  AstigmatismCurveData,
  ChromaticFocalShiftData,
  DiffractionMtfData,
  DiffractionPsfData,
  FieldCurveData,
  GeoPsfData,
  LongitudinalSphericalAberrationData,
  OpdFanData,
  RayFanData,
  SpotDiagramData,
  StrehlVsWavelengthData,
  WavefrontMapData,
  YYbarData,
} from "@/features/analysis/types/plotData";
import type { SeidelData } from "@/features/lens-editor/types/seidelData";
import type {
  GlassOptimizationConfig,
  GlassOptimizationReport,
  OptimizationConfig,
  OptimizationProgressEntry,
  OptimizationReport,
} from "@/features/optimization/types/optimizationWorkerTypes";
import type {
  ZernikeData,
  ZernikeOrdering,
  ZernikePupilSpace,
} from "@/features/lens-editor/types/zernikeData";
import type {
  AllGlassCatalogsData,
  UserDefinedMaterialsData,
  UserDefinedGlassInput,
} from "@/features/glass-map/types/glassMap";
import type { ImagePoint } from "@/shared/components/providers/ImagePointProvider";
import { requestPyodideAssetCaching } from "@/shared/hooks/useServiceWorkerRegistration";
import { createPyodideWorker } from "@/workers/createPyodideWorker";
import {
  getPyodideErrorMessage,
  runPyodideOperation,
  withPyodideErrorHandling,
} from "@/shared/lib/pyodideErrors";
import {
  clearAnalysisCache,
  _resetAnalysisCache,
} from "@/features/analysis/lib/analysisCache";

/** Determinate worker initialization percentage and status text. */
export interface InitProgress {
  readonly value: number;
  readonly status: string;
}

type InitProgressCallback = (progress: InitProgress) => void | Promise<void>;

/** Typed Comlink surface: failures expose approved text without diagnostic stacks or causes. */
export interface PyodideWorkerAPI {
  /** Initializes the worker and optionally reports deterministic startup milestones. */
  init(onProgress?: InitProgressCallback): Promise<void>;
  /** Returns first-order optical data for a model. */
  getFirstOrderData(
    opticalModel: OpticalModel,
  ): Promise<Record<string, number>>;
  /** Returns sequential Object-through-Image surface semi-diameters. */
  getSurfaceSemiDiameters(opticalModel: OpticalModel): Promise<number[]>;
  /** Returns a themed base64 lens-layout image. */
  plotLensLayout(opticalModel: OpticalModel, isDark: boolean): Promise<string>;
  /** Returns transverse ray-fan data for one field and image reference. Sampling defaults to 21 per fan axis. */
  getRayFanData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
  ): Promise<RayFanData>;
  /** Returns OPD-fan data for one field and image reference. Sampling defaults to 21 per fan axis. */
  getOpdFanData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
  ): Promise<OpdFanData>;
  /** Returns spot-diagram points for one field and image reference. Sampling defaults to 21 per grid dimension. */
  getSpotDiagramData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
  ): Promise<SpotDiagramData>;
  /** Returns field-curvature data for one wavelength. */
  getFieldCurvatureData(
    opticalModel: OpticalModel,
    wvlIndex: number,
  ): Promise<FieldCurveData>;
  /** Returns astigmatism data for one wavelength. */
  getAstigmatismCurveData(
    opticalModel: OpticalModel,
    wvlIndex: number,
  ): Promise<AstigmatismCurveData>;
  /** Returns longitudinal spherical-aberration data for all wavelengths. */
  getLSAData(
    opticalModel: OpticalModel,
  ): Promise<LongitudinalSphericalAberrationData>;
  /** Returns paraxial marginal- and chief-ray heights for the y-ȳ diagram. */
  getYYbarData(opticalModel: OpticalModel): Promise<YYbarData>;
  /** Returns a sampled wavefront map. */
  getWavefrontData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wvlIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
  ): Promise<WavefrontMapData>;
  /** Returns Strehl values sampled across wavelength. */
  getStrehlVsWavelengthData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    imagePoint?: ImagePoint,
    wavelengthSamples?: number,
    numRays?: number,
  ): Promise<StrehlVsWavelengthData>;
  /** Returns best-focus shift across wavelength for one field, relative to the reference wavelength. */
  getChromaticFocalShiftData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wavelengthSamples?: number,
    numRays?: number,
  ): Promise<ChromaticFocalShiftData>;
  /** Returns geometric-PSF points. Sampling defaults to 128 per grid dimension. */
  getGeoPSFData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wvlIndex: number,
    numRays?: number,
  ): Promise<GeoPsfData>;
  /** Returns a sampled diffraction-PSF grid. */
  getDiffractionPSFData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wvlIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
    maxDims?: number,
  ): Promise<DiffractionPsfData>;
  /** Returns diffraction-MTF line data. */
  getDiffractionMTFData(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wvlIndex: number,
    imagePoint?: ImagePoint,
    numRays?: number,
    maxDims?: number,
  ): Promise<DiffractionMtfData>;
  /** Returns third-order Seidel and primary chromatic aberration data. */
  get3rdOrderSeidelData(opticalModel: OpticalModel): Promise<SeidelData>;
  /** Returns ordered coefficients and metrics in the selected pupil space (Entrance by default). */
  getZernikeCoefficients(
    opticalModel: OpticalModel,
    fieldIndex: number,
    wvlIndex: number,
    imagePoint?: ImagePoint,
    numTerms?: number,
    ordering?: ZernikeOrdering,
    pupilSpace?: ZernikePupilSpace,
  ): Promise<ZernikeData>;
  /** Focuses by monochromatic RMS spot radius. */
  focusByMonoRmsSpot(
    opticalModel: OpticalModel,
    fieldIndex: number,
  ): Promise<FocusingResult>;
  /** Focuses by monochromatic Strehl ratio. */
  focusByMonoStrehl(
    opticalModel: OpticalModel,
    fieldIndex: number,
  ): Promise<FocusingResult>;
  /** Focuses by polychromatic RMS spot radius. */
  focusByPolyRmsSpot(
    opticalModel: OpticalModel,
    fieldIndex: number,
  ): Promise<FocusingResult>;
  /** Focuses by polychromatic Strehl ratio. */
  focusByPolyStrehl(
    opticalModel: OpticalModel,
    fieldIndex: number,
  ): Promise<FocusingResult>;
  /** Returns all normalized built-in glass catalogs. */
  getAllGlassCatalogsData(): Promise<AllGlassCatalogsData>;
  /** Adds tabulated user-defined materials. */
  addUserDefinedGlasses(
    materials: readonly UserDefinedGlassInput[],
  ): Promise<UserDefinedMaterialsData>;
  /** Deletes named user-defined materials. */
  deleteUserDefinedGlasses(names: readonly string[]): Promise<void>;
  /** Replaces tabulated user-defined materials. */
  updateUserDefinedGlasses(
    materials: readonly UserDefinedGlassInput[],
  ): Promise<UserDefinedMaterialsData>;
  /** Returns named user-defined materials. */
  getUserDefinedGlasses(
    names: readonly string[],
  ): Promise<UserDefinedMaterialsData>;
  /** Reports whether shared-buffer optimization interruption is available. */
  canInterruptOptimization(): Promise<boolean>;
  /** Signals the active optimization only when its run id matches. */
  requestOptimizationStop(
    runId: string,
  ): Promise<{ readonly signaled: boolean }>;
  /** Evaluates residuals without running the optimizer. */
  evaluateOptimizationProblem(
    opticalModel: OpticalModel,
    config: OptimizationConfig,
    imagePoint?: ImagePoint,
  ): Promise<OptimizationReport>;
  /** Runs optimization; ordinary Python failures resolve as typed rollback reports. */
  optimizeOpm(
    opticalModel: OpticalModel,
    config: OptimizationConfig,
    imagePoint?: ImagePoint,
    onProgress?: (
      progress: ReadonlyArray<OptimizationProgressEntry>,
    ) => void | Promise<void>,
    runId?: string,
    interruptBuffer?: SharedArrayBuffer,
  ): Promise<OptimizationReport>;
  /** Runs mixed optimization with live Special/Custom materials; ordinary Python failures resolve as typed rollback reports. */
  optimizeGlasses(
    opticalModel: OpticalModel,
    config: GlassOptimizationConfig,
    imagePoint?: ImagePoint,
    onProgress?: (
      progress: ReadonlyArray<OptimizationProgressEntry>,
    ) => void | Promise<void>,
    runId?: string,
    interruptBuffer?: SharedArrayBuffer,
  ): Promise<GlassOptimizationReport>;
}

// Singleton state — shared across all hook instances
let singletonProxy: PyodideWorkerAPI | undefined;
let singletonInitPromise: Promise<void> | undefined;
let singletonInitProgress: InitProgress = {
  value: 0,
  status: "Starting worker",
};
const initProgressListeners = new Set<(progress: InitProgress) => void>();

/** Wraps custom-glass mutations with eager and settlement-time cache invalidation. */
export function withAnalysisCacheInvalidation(
  proxy: PyodideWorkerAPI,
): PyodideWorkerAPI {
  const invalidateMutation =
    <TArgs extends readonly unknown[], TResult>(
      mutation: (...args: TArgs) => Promise<TResult>,
    ) =>
    async (...args: TArgs): Promise<TResult> => {
      clearAnalysisCache();
      try {
        return await mutation(...args);
      } finally {
        clearAnalysisCache();
      }
    };

  return new Proxy(proxy, {
    get(target, property, receiver) {
      if (property === "addUserDefinedGlasses") {
        return invalidateMutation(target.addUserDefinedGlasses.bind(target));
      }
      if (property === "updateUserDefinedGlasses") {
        return invalidateMutation(target.updateUserDefinedGlasses.bind(target));
      }
      if (property === "deleteUserDefinedGlasses") {
        return invalidateMutation(target.deleteUserDefinedGlasses.bind(target));
      }
      return Reflect.get(target, property, receiver) as unknown;
    },
  });
}

function getProxy(): PyodideWorkerAPI {
  if (!singletonProxy) {
    const worker = createPyodideWorker();
    singletonProxy = withAnalysisCacheInvalidation(
      withPyodideErrorHandling(
        wrap<PyodideWorkerAPI>(worker),
        typeof worker.addEventListener === "function" ? worker : undefined,
      ),
    );
  }
  return singletonProxy;
}

function initOnce(): Promise<void> {
  if (!singletonInitPromise) {
    singletonInitPromise = runPyodideOperation(
      "init",
      () =>
        getProxy().init(
          comlinkProxy((progress: InitProgress) => {
            singletonInitProgress = progress;
            initProgressListeners.forEach((listener) => {
              listener(progress);
            });
          }),
        ),
      "transport",
    );
    // Consumers of the returned promise report initialization failures.
    singletonInitPromise.then(requestPyodideAssetCaching).catch(() => {});
  }
  return singletonInitPromise;
}

/**
 * Initialise the singleton Pyodide web worker and expose a typed Comlink proxy to the rest of the app. All RayOptics computations run in the web worker; this hook provides the React interface to them.
 *
 * @remarks
 * ## Behavior
 *
 * 1. On first render the hook calls `initOnce()`, which:
 * - Calls `createPyodideWorker()` once to create the underlying `Worker`.
 * - Wraps the worker with `comlink.wrap<PyodideWorkerAPI>()` to produce `singletonProxy`.
 * - Calls `proxy.init(comlink.proxy(...))` once and stores the resulting promise in `singletonInitPromise`.
 * - Fans worker progress callbacks out to all mounted hook instances.
 * 2. When the init promise resolves, `isReady` becomes `true` and `proxy` is returned.
 * 3. Subsequent hook instances (e.g. in sibling components) reuse `singletonProxy` and `singletonInitPromise` — `init()` is never called more than once.
 * 4. Initialization and worker creation failures share one logged, sanitized rejection;
 *    `error` contains approved initialization text and `proxy` remains `undefined`.
 *    Later transport faults are sanitized by the singleton proxy. Worker-normalized
 *    errors pass through without duplicate logs, including shared cached requests.
 * 5. `initProgress` starts as `{ value: 0, status: "Starting worker" }` and updates as the worker emits initialization milestones.
 *
 * ## Edge Cases / Error Handling
 *
 * - Multiple hook instances share the same singleton proxy and init promise — calling the hook from many components is safe.
 * - Errors from `proxy.init()` are caught and stored as a plain string in `error`; the worker itself remains alive.
 * - `proxy` is `undefined` while initialising, preventing callers from invoking methods before the worker is ready.
 * - `plotLensLayout` requires the caller to provide `isDark`; the worker derives any diffraction-grating-dependent overlay from the `OpticalModel`.
 * - `evaluateOptimizationProblem` and `optimizeOpm` share the same report shape, so optimization UIs can preview residuals before running the full solve. `optimizeGlasses` extends that report with initial/final glass identities and categorical optimizer metadata.
 * - User-defined glass APIs are passed through to the worker as typed Comlink methods. Add/update/delete clear the app-lifetime analysis cache immediately before invocation and again after settlement, including rejection. Add/update/get return the bare Python material map keyed by glass name; delete resolves with no payload.
 * - `canInterruptOptimization()` reports whether the initialized worker can install a Pyodide interrupt buffer.
 * - `requestOptimizationStop(runId)` asks the worker to signal the currently active optimization only when the run id still matches; late or stale run ids return `{ signaled: false }`.
 * - `optimizeOpm` and `optimizeGlasses` accept the same optional streamed progress callback and interruption arguments; callers that pass a function must wrap it with `comlink.proxy(...)` before invoking the worker. A requested stop interrupts only the solver phase: a stop before solving yields a zero-progress `status: "stopped"` report and a stop after solving returns the completed report, so Stop never rejects with `KeyboardInterrupt`. The worker injects its four bundled Special media and live user-defined registry into glass runs, and glass progress may additionally include canonical phase, surface, and candidate context. Ordinary Python setup/runtime exceptions resolve with `success: false`, `status: "error"`, and restored or empty state; executor, JSON parsing, and Comlink transport failures still reject.
 * - `init` accepts an optional progress callback for determinate startup milestones; `usePyodide` owns the Comlink proxy wrapping for this callback.
 * - `_resetSingleton()` is exported for test isolation only — NOT for production use.
 *
 * This pattern keeps child components testable without requiring a real Pyodide worker.
 */
export function usePyodide(): {
  proxy: PyodideWorkerAPI | undefined;
  isReady: boolean;
  error: string | undefined;
  initProgress: InitProgress;
} {
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [initProgress, setInitProgress] = useState<InitProgress>(
    singletonInitProgress,
  );
  const initCalled = useRef(false);

  useEffect(() => {
    initProgressListeners.add(setInitProgress);

    if (!initCalled.current) {
      initCalled.current = true;

      initOnce()
        .then(() => setIsReady(true))
        .catch((err: unknown) => {
          setError(getPyodideErrorMessage(err));
        });
    }

    return () => {
      initProgressListeners.delete(setInitProgress);
    };
  }, []);

  return {
    proxy: isReady ? getProxy() : undefined,
    isReady,
    error,
    initProgress,
  };
}

/** Reset singleton state. Only for testing. */
export function _resetSingleton(): void {
  _resetAnalysisCache();
  singletonProxy = undefined;
  singletonInitPromise = undefined;
  singletonInitProgress = {
    value: 0,
    status: "Starting worker",
  };
  initProgressListeners.clear();
}
