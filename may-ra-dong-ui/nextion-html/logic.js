(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NextionLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_TIME_ZONE = 'Asia/Ho_Chi_Minh';
  var UART_HEADER = [87, 49, 49, 48, 52]; // W1104, from page0.tm0.
  var formatters = new Map();

  function createState() {
    return { page: 'home', temperature: 0, wifiPicture: 1, buffer: [] };
  }

  function receive(state, input) {
    if (typeof input === 'string') {
      for (var i = 0; i < input.length; i += 1) {
        state.buffer.push(input.charCodeAt(i) & 255);
      }
    } else if (input instanceof Uint8Array) {
      for (var j = 0; j < input.length; j += 1) state.buffer.push(input[j]);
    } else {
      throw new TypeError('UART input must be a string or Uint8Array.');
    }
    return state.buffer.length;
  }

  function tickUart(state) {
    // tm0 belongs to page0, so it stops while another page is open.
    if (state.page !== 'home') return null;

    var buffer = state.buffer;
    var start = buffer.indexOf(58);
    if (start < 0) {
      buffer.length = 0;
      return null;
    }
    if (start > 0) buffer.splice(0, start);
    if (buffer.length < 10) return null;

    for (var i = 0; i < UART_HEADER.length; i += 1) {
      if (buffer[i + 1] !== UART_HEADER[i]) {
        // The HMI discards only the colon on a bad header, then waits 50 ms.
        buffer.splice(0, 1);
        return null;
      }
    }

    var frame = buffer.splice(0, 10);
    // Preserve the original arithmetic, including its lack of digit validation.
    var value = (frame[6] - 48) * 1000 + (frame[7] - 48) * 100
      + (frame[8] - 48) * 10 + (frame[9] - 48);
    state.temperature = value;
    return { value: value, frame: frame };
  }

  function navigate(state, page) {
    if (!['home','datetime','network','settings','calib','boot','info','history','setup','barcode','monitor','detail'].includes(page)) {
      throw new RangeError('Unknown page: ' + page);
    }
    state.page = page;
    if (page === 'home') {
      // temp0 and p1 are local (vscope=0), reset by a page0 reload.
      state.temperature = 0;
      state.wifiPicture = 1;
    }
    return state;
  }

  function toggleWifi(state) {
    if (state.page === 'home') {
      state.wifiPicture = state.wifiPicture === 1 ? 2 : 1;
    }
    return state.wifiPicture;
  }

  function isIntegerIn(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }

  function validateDate(parts) {
    if (!parts || !isIntegerIn(parts.year, 2000, 2099)
      || !isIntegerIn(parts.month, 1, 12) || !isIntegerIn(parts.day, 1, 31)) {
      return false;
    }
    var lastDay = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
    return parts.day <= lastDay;
  }

  function validateTime(parts) {
    return Boolean(parts && isIntegerIn(parts.hour, 0, 23)
      && isIntegerIn(parts.minute, 0, 59) && isIntegerIn(parts.second, 0, 59));
  }

  function partsFromEpoch(epoch, timeZone) {
    timeZone = timeZone || DEFAULT_TIME_ZONE;
    var formatter = formatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      });
      formatters.set(timeZone, formatter);
    }
    var result = {};
    formatter.formatToParts(new Date(epoch)).forEach(function (part) {
      if (part.type !== 'literal') result[part.type] = Number(part.value);
    });
    return result;
  }

  function utcOf(parts) {
    return Date.UTC(parts.year, parts.month - 1, parts.day,
      parts.hour, parts.minute, parts.second);
  }

  function epochFromParts(parts, timeZone) {
    if (!validateDate(parts) || !validateTime(parts)) return null;
    timeZone = timeZone || DEFAULT_TIME_ZONE;
    var target = utcOf(parts);
    var epoch = target;
    // Find the UTC instant displaying these local RTC parts. This also handles
    // optional non-Vietnam zones; a nonexistent DST local time returns null.
    for (var attempt = 0; attempt < 4; attempt += 1) {
      var correction = target - utcOf(partsFromEpoch(epoch, timeZone));
      if (correction === 0) return epoch;
      epoch += correction;
    }
    return null;
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function formatHome(parts) {
    return pad2(parts.hour) + ':' + pad2(parts.minute) + ' | '
      + pad2(parts.day) + '/' + pad2(parts.month) + '/' + parts.year;
  }

  function formatTime(parts) {
    return pad2(parts.hour) + ' : ' + pad2(parts.minute) + ' : ' + pad2(parts.second);
  }

  function formatDate(parts) {
    return parts.year + ' - ' + pad2(parts.month) + ' - ' + pad2(parts.day);
  }

  return Object.freeze({
    DEFAULT_TIME_ZONE: DEFAULT_TIME_ZONE,
    UART_INTERVAL_MS: 50,
    CLOCK_INTERVAL_MS: 1000,
    TEMPERATURE_DECIMAL_PLACES: 0,
    createState: createState,
    receive: receive,
    tickUart: tickUart,
    navigate: navigate,
    toggleWifi: toggleWifi,
    validateDate: validateDate,
    validateTime: validateTime,
    partsFromEpoch: partsFromEpoch,
    epochFromParts: epochFromParts,
    formatHome: formatHome,
    formatTime: formatTime,
    formatDate: formatDate
  });
});
