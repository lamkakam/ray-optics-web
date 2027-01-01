import { renderHook } from "@testing-library/react";
import {
  useServiceWorkerRegistration,
  registerServiceWorker,
  requestPyodideAssetCaching,
} from "../useServiceWorkerRegistration";

const incomingBasePath = process.env.NEXT_PUBLIC_BASE_PATH;
const incomingNavigator = global.navigator;

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_BASE_PATH;
});

afterEach(() => {
  if (incomingBasePath === undefined) {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
  } else {
    process.env.NEXT_PUBLIC_BASE_PATH = incomingBasePath;
  }

  Object.defineProperty(global, "navigator", {
    configurable: true,
    value: incomingNavigator,
    writable: true,
  });
});

describe("registerServiceWorker", () => {
  it("calls navigator.serviceWorker.register with the SW path", async () => {
    const mockRegister = jest.fn().mockResolvedValue({});
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: { register: mockRegister } },
      writable: true,
    });

    await registerServiceWorker();

    expect(mockRegister).toHaveBeenCalledWith("/pyodide-sw.js", {
      updateViaCache: "none",
    });
  });

  it("prefixes the SW path with NEXT_PUBLIC_BASE_PATH when set", async () => {
    const mockRegister = jest.fn().mockResolvedValue({});
    process.env.NEXT_PUBLIC_BASE_PATH = "/ray-optics-web";
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: { register: mockRegister } },
      writable: true,
    });

    await registerServiceWorker();

    expect(mockRegister).toHaveBeenCalledWith("/ray-optics-web/pyodide-sw.js", {
      updateViaCache: "none",
    });
  });

  it("no-ops if serviceWorker is not supported", async () => {
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: {},
      writable: true,
    });

    // Should not throw
    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });

  it("does not throw if registration fails", async () => {
    const mockRegister = jest.fn().mockRejectedValue(new Error("SW failed"));
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: { register: mockRegister } },
      writable: true,
    });

    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });
});

describe("useServiceWorkerRegistration", () => {
  it("calls registerServiceWorker on mount", () => {
    const mockRegister = jest.fn().mockResolvedValue({});
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: { register: mockRegister } },
      writable: true,
    });

    renderHook(() => useServiceWorkerRegistration());

    expect(mockRegister).toHaveBeenCalledWith("/pyodide-sw.js", {
      updateViaCache: "none",
    });
  });

  it("registers only once across rerenders", () => {
    const mockRegister = jest.fn().mockResolvedValue({});
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: { register: mockRegister } },
      writable: true,
    });
    const { rerender } = renderHook(() => useServiceWorkerRegistration());

    rerender();

    expect(mockRegister).toHaveBeenCalledTimes(1);
  });
});

describe("requestPyodideAssetCaching", () => {
  const message = { type: "cache-pyodide-assets" };

  function installServiceWorkerContainer(ready: Promise<unknown>) {
    const container = Object.assign(new EventTarget(), {
      ready,
      controller: undefined as { postMessage: jest.Mock } | undefined,
    });
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: { serviceWorker: container },
      writable: true,
    });
    return container;
  }

  it("asks the active worker to cache missing assets", async () => {
    const active = { postMessage: jest.fn() };
    installServiceWorkerContainer(Promise.resolve({ active }));

    await requestPyodideAssetCaching();

    expect(active.postMessage).toHaveBeenCalledWith(message);
  });

  it("repeats the request when an updated worker takes control", async () => {
    const container = installServiceWorkerContainer(
      Promise.resolve({ active: { postMessage: jest.fn() } }),
    );
    await requestPyodideAssetCaching();
    const updated = { postMessage: jest.fn() };
    container.controller = updated;

    container.dispatchEvent(new Event("controllerchange"));

    expect(updated.postMessage).toHaveBeenCalledWith(message);
  });

  it("does nothing when service workers are unsupported", async () => {
    Object.defineProperty(global, "navigator", {
      configurable: true,
      value: {},
      writable: true,
    });
    await expect(requestPyodideAssetCaching()).resolves.toBeUndefined();
  });
});
