/* EyeClock: how the schematic is painted. Nothing here changes what a drawing means. The colour code, positions,
   sizes and outlines stay exactly as the renderer made them. Findings get shaded fills, a slightly uneven
   hand-drawn edge and a soft shadow, and the chart gets a faint paper grain. The site, the browser extension
   and the printed list all paint through this one file, so they match. */
(function (root) {
  'use strict';
  var INKS = { red: ['#cf2a27', '#e66a61', '#a81e1c'], blue: ['#1d4ed8', '#5b82ea', '#1a3fae'], green: ['#15803d', '#3aa864', '#0f6130'],
    yellow: ['#e0a800', '#f0c544', '#b98a00'], brown: ['#7c4a1e', '#a06a38', '#5f3814'], orange: ['#e2711d', '#f0954f', '#b95a14'] };
  var grads = '';
  Object.keys(INKS).forEach(function (k) {
    var c = INKS[k];
    grads += '<radialGradient id="ic-' + k + '" cx="46%" cy="42%" r="70%"><stop offset="0" stop-color="' + c[1] + '"/><stop offset=".55" stop-color="' + c[0] + '"/><stop offset="1" stop-color="' + c[2] + '"/></radialGradient>';
  });
  function defs(w, h) {
    return '<defs>' + grads +
      '<radialGradient id="ic-fundus" gradientUnits="userSpaceOnUse" cx="220" cy="220" r="186"><stop offset="0" stop-color="#f6c9ae" stop-opacity=".15"/><stop offset=".6" stop-color="#f3bfa2" stop-opacity=".09"/><stop offset="1" stop-color="#eeb597" stop-opacity=".04"/></radialGradient>' +
      '<radialGradient id="ic-limbus" gradientUnits="userSpaceOnUse" cx="220" cy="165" r="66"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".72" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#3b2f2a" stop-opacity=".13"/></radialGradient>' +
      '<filter id="ic-hand" filterUnits="userSpaceOnUse" x="0" y="0" width="' + w + '" height="' + h + '" color-interpolation-filters="sRGB">' +
        '<feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="7" result="n"/>' +
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
        '<feGaussianBlur in="d" stdDeviation=".35" result="b"/>' +
        '<feGaussianBlur in="SourceAlpha" stdDeviation="1.7" result="s"/><feOffset in="s" dy=".8" result="o"/>' +
        '<feComponentTransfer in="o" result="sh"><feFuncA type="linear" slope=".17"/></feComponentTransfer>' +
        '<feMerge><feMergeNode in="sh"/><feMergeNode in="b"/></feMerge></filter>' +
      '<filter id="ic-grain" filterUnits="userSpaceOnUse" x="0" y="0" width="' + w + '" height="' + h + '" color-interpolation-filters="sRGB">' +
        '<feTurbulence type="fractalNoise" baseFrequency=".6" numOctaves="3" seed="11" result="n"/>' +
        '<feColorMatrix in="n" type="matrix" values="0 0 0 0 .45  0 0 0 0 .32  0 0 0 0 .24  0 0 0 .26 -.1" result="g"/>' +
        '<feComposite in="g" in2="SourceGraphic" operator="in"/></filter>' +
      '</defs>';
  }
  function soft(svg, chart) {
    svg = String(svg);
    if (svg.indexOf('id="ic-hand"') >= 0) return svg;                       // already painted
    var front = chart === 'anterior' || (chart == null && svg.indexOf('ch-anterior-') >= 0);
    Object.keys(INKS).forEach(function (k) { svg = svg.split('fill="' + INKS[k][0] + '"').join('fill="url(#ic-' + k + ')"'); });
    svg = svg.split('<g class="ch-body">').join('<g class="ch-body" filter="url(#ic-hand)">');
    var under = front
      ? '<circle cx="220" cy="165" r="63.5" fill="url(#ic-limbus)" pointer-events="none"/><circle cx="220" cy="165" r="63.5" fill="#fff" filter="url(#ic-grain)" pointer-events="none"/>'
      : '<circle cx="220" cy="220" r="186" fill="url(#ic-fundus)" pointer-events="none"/><circle cx="220" cy="220" r="186" fill="#fff" filter="url(#ic-grain)" pointer-events="none"/>';
    var i = svg.indexOf('<g class="ch-findings"');
    svg = i >= 0 ? svg.slice(0, i) + under + svg.slice(i) : svg + under;
    return defs(440, front ? 330 : 440) + svg;
  }
  root.CH = root.CH || {}; root.CH.soft = soft;
})(typeof globalThis !== 'undefined' ? globalThis : this);
