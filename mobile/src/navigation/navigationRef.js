import { createNavigationContainerRef } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

let pendingResetRoute = null;

export const resetToRoute = (routeName) => {
  if (navigationRef.isReady()) {
    pendingResetRoute = null;
    navigationRef.reset({
      index: 0,
      routes: [{ name: routeName }],
    });
  } else {
    pendingResetRoute = routeName;
  }
};

export const flushPendingNavigationReset = () => {
  if (pendingResetRoute && navigationRef.isReady()) {
    const target = pendingResetRoute;
    pendingResetRoute = null;
    navigationRef.reset({
      index: 0,
      routes: [{ name: target }],
    });
  }
};
