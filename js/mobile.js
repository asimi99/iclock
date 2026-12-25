/* Phone layout: the voice console becomes a bottom sheet that opens from a strip. */
(function () {
  'use strict';
  var con = document.querySelector('.console');
  if (!con || !window.matchMedia || (window.CH && CH.drawOnly)) return;
  var mq = window.matchMedia('(max-width: 720px)');

  var open = document.createElement('button');
  open.type = 'button';
  open.className = 'plain sheet-open-btn';
  open.setAttribute('aria-label', 'Open the voice log');

  var head = document.createElement('div');
  head.className = 'sheet-head';
  var title = document.createElement('h2');
  title.textContent = 'Voice log';
  var close = document.createElement('button');
  close.type = 'button';
  close.className = 'quiet sheet-close';
  close.textContent = 'Done';
  head.appendChild(title);
  head.appendChild(close);

  con.insertBefore(head, con.firstChild);
  con.appendChild(open);

  function set(on) {
    document.body.classList.toggle('sheet-open', !!on);
    if (on) { var log = document.getElementById('log'); if (log) log.scrollTop = log.scrollHeight; }
  }
  open.addEventListener('click', function () { if (mq.matches) set(true); });
  close.addEventListener('click', function () { set(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
  var demo = document.getElementById('demoBtn');
  if (demo) demo.addEventListener('click', function () { set(false); });
  Array.prototype.forEach.call(document.querySelectorAll('.tabs, .more'), function (n) { n.addEventListener('click', function () { set(false); }); });
  var onChange = function () { if (!mq.matches) set(false); };
  if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
})();
