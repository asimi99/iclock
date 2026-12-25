/* Which EyeClock this is: the drawing tool, or with ?charting in the address the older charting screens. */
(function () {
  'use strict';
  var CH = window.CH = window.CH || {}, charting = /[?&]charting\b/.test(location.search);
  CH.drawOnly = !charting;
  document.getElementById('cssDraw').media = charting ? 'not all' : 'all';
  document.getElementById('cssCharting').media = charting ? 'all' : 'not all';
})();
