import { isRunningInExpoGo } from 'expo';

export function isExpoGo() {
  try {
    return isRunningInExpoGo();
  } catch {
    return false;
  }
}

export default {
  isExpoGo,
};
