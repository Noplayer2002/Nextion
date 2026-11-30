/* Read-only Network display model and preview fixtures for the Nextion HTML UI.
 * Source contract: analysis/network-contract.md. No UART or device integration.
 */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NextionNetwork = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var waiting = Object.freeze({
    localIp: "—", subnetMask: "—", serverIp: "—", serverPort: null,
    tcpStatus: null, netLevel: null
  });
  var presets = Object.freeze({
    waiting: waiting,
    online: Object.freeze({
      localIp: "192.168.1.88", subnetMask: "255.255.255.0",
      serverIp: "192.168.1.100", serverPort: 5000, tcpStatus: 1, netLevel: 3
    }),
    wifi: Object.freeze({
      localIp: "192.168.1.88", subnetMask: "255.255.255.0",
      serverIp: "192.168.1.100", serverPort: 5000, tcpStatus: 0, netLevel: 1
    }),
    cloudError: Object.freeze({
      localIp: "192.168.1.88", subnetMask: "255.255.255.0",
      serverIp: "192.168.1.100", serverPort: 5000, tcpStatus: 0, netLevel: 2
    }),
    offline: Object.freeze({
      localIp: "0.0.0.0", subnetMask: "0.0.0.0",
      serverIp: "192.168.1.100", serverPort: 5000, tcpStatus: 0, netLevel: 0
    })
  });

  function getPreset(key) {
    var source = Object.prototype.hasOwnProperty.call(presets, key) ? presets[key] : waiting;
    return {
      localIp: source.localIp, subnetMask: source.subnetMask,
      serverIp: source.serverIp, serverPort: source.serverPort,
      tcpStatus: source.tcpStatus, netLevel: source.netLevel
    };
  }

  function status(label, tone) {
    return { label: label, tone: tone };
  }

  function getStatus(data) {
    data = data || waiting;
    var level = data.netLevel;
    var known = level === 0 || level === 1 || level === 2 || level === 3;
    var wifi = !known ? status("Waiting", "neutral") :
      level >= 1 ? status("Connected", "positive") : status("Disconnected", "negative");
    var tcp = data.tcpStatus === 1 ? status("Connected", "positive") :
      data.tcpStatus === 0 ? status("Disconnected", "negative") : status("Waiting", "neutral");
    var cloud = !known ? status("Waiting", "neutral") :
      level === 3 ? status("Online", "positive") :
      level === 2 ? status("Error", "negative") :
      level === 1 ? status("Waiting", "warning") : status("Offline", "negative");
    return { wifi: wifi, tcp: tcp, cloud: cloud };
  }

  return Object.freeze({
    fc: Object.freeze({ localIp: "1A", subnetMask: "1B", serverIp: "1C", serverPort: "1D", status: "20" }),
    presets: presets,
    getPreset: getPreset,
    getStatus: getStatus
  });
}));