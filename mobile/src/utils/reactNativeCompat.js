/**
 * React Native 0.88+ removed InteractionManager from core, throwing an invariant
 * error if accessed by third-party libraries (e.g. @react-navigation/stack).
 * Defining a configurable shim early before navigation/UI imports avoids crashes.
 */
try {
  const ReactNative = require('react-native');
  const descriptor = Object.getOwnPropertyDescriptor(ReactNative, 'InteractionManager');
  if (descriptor?.configurable) {
    let needsShim = false;
    try {
      needsShim = !ReactNative.InteractionManager;
    } catch {
      needsShim = true;
    }
    if (needsShim) {
      let nextHandle = 1;
      const runTask = (task) => {
        if (typeof task !== 'function') {
          return { then: (cb) => Promise.resolve().then(cb), cancel: () => {} };
        }
        const scheduleFn = typeof global.requestIdleCallback === 'function'
          ? global.requestIdleCallback
          : (cb) => setTimeout(cb, 0);
        let cancelled = false;
        const id = scheduleFn(() => {
          if (!cancelled) task();
        });
        return {
          then: (onFulfilled, onRejected) => new Promise((resolve) => {
            scheduleFn(() => resolve(!cancelled ? task() : undefined));
          }).then(onFulfilled, onRejected),
          cancel: () => {
            cancelled = true;
            if (typeof global.cancelIdleCallback === 'function' && scheduleFn === global.requestIdleCallback) {
              global.cancelIdleCallback(id);
            } else {
              clearTimeout(id);
            }
          },
        };
      };

      Object.defineProperty(ReactNative, 'InteractionManager', {
        configurable: true,
        enumerable: true,
        value: {
          runAfterInteractions: (task) => runTask(typeof task === 'function' ? task : task?.gen),
          createInteractionHandle: () => nextHandle++,
          clearInteractionHandle: () => {},
          setDeadline: () => {},
          Events: { interactionStart: 'interactionStart', interactionComplete: 'interactionComplete' },
        },
      });
    }
  }
} catch {}
