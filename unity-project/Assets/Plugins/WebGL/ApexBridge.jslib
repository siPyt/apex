mergeInto(LibraryManager.library, {
  // Copies the host page's touch-control state (window.__apexUnityInput) into the Unity heap.
  // Slots 2..4 are per-frame accumulators (look dx, look dy, zoom) and are consumed here.
  ApexBridge_ReadInput: function (ptr, count) {
    var src = (typeof window !== 'undefined') ? window.__apexUnityInput : null;
    if (!src) return 0;
    var base = ptr >> 2;
    for (var i = 0; i < count; i++) {
      HEAPF32[base + i] = src[i] || 0;
    }
    src[2] = 0;
    src[3] = 0;
    src[4] = 0;
    return 1;
  },

  ApexBridge_Telemetry: function (jsonPtr) {
    var cb = (typeof window !== 'undefined') ? window.__apexUnityTelemetry : null;
    if (!cb) return;
    try { cb(UTF8ToString(jsonPtr)); } catch (e) { }
  },

  ApexBridge_Ready: function () {
    var cb = (typeof window !== 'undefined') ? window.__apexUnityReady : null;
    if (!cb) return;
    try { cb(); } catch (e) { }
  },

  ApexBridge_IsTouch: function () {
    // Touch is the primary input (phones/tablets). Touchscreen laptops with a mouse/trackpad stay desktop.
    try {
      var mm = window.matchMedia;
      var coarse = mm && mm('(pointer: coarse)').matches;
      var finePointer = mm && mm('(any-pointer: fine)').matches;
      return (coarse || ((navigator.maxTouchPoints || 0) > 0 && !finePointer)) ? 1 : 0;
    } catch (e) {
      return 0;
    }
  }
});
