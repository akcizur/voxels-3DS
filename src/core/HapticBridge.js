export class HapticBridge {
  constructor(onVisualFallback = () => {}) {
    this.onVisualFallback = onVisualFallback;
  }

  trigger(kind = 'selection') {
    // Optional native bridges can be supplied by a Capacitor/host app without
    // making the browser version depend on a native wrapper.
    const webkit = window.webkit?.messageHandlers?.real3dHaptics;
    if (webkit?.postMessage) {
      webkit.postMessage({ type: kind });
      return true;
    }
    const android = window.Real3DHaptics;
    if (typeof android?.trigger === 'function') {
      android.trigger(kind);
      return true;
    }
    const plugin = window.Capacitor?.Plugins?.Haptics;
    if (plugin) {
      const task = kind === 'success'
        ? plugin.notification?.({ type: 'SUCCESS' })
        : kind === 'warning'
          ? plugin.notification?.({ type: 'WARNING' })
          : kind === 'snap'
            ? plugin.impact?.({ style: 'LIGHT' })
            : plugin.selectionChanged?.();
      if (task?.catch) task.catch(() => this.onVisualFallback(kind));
      if (task) return true;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const patterns = { selection: 7, snap: 13, warning: [15, 35, 25], success: [12, 30, 18] };
      const worked = navigator.vibrate(patterns[kind] || 7);
      if (worked !== false) return true;
    }
    this.onVisualFallback(kind);
    return false;
  }
}
