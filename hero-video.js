/* 德育银行 · 首屏动态插画视频控制
   - 视频默认可见（CSS opacity:1），不依赖 JS 才显示；自动播放失败时显示 poster 静态图
   - 首次点击/触摸时再次尝试播放（兜底被浏览器拦截自动播放的情况）
   - 循环结束前短暂淡出到静态底图（.is-fading），掩盖首尾帧差异
   注：不因 prefers-reduced-motion 关闭动画（站点的核心视觉就是动态插画） */
(function () {
  var v = document.getElementById("hero-video");
  if (!v) return;
  var tryPlay = function () { var p = v.play && v.play(); if (p && p.catch) p.catch(function () {}); };
  v.addEventListener("timeupdate", function () {
    var d = v.duration || 8;
    if (d - v.currentTime < 0.28) v.classList.add("is-fading");
    else v.classList.remove("is-fading");
  });
  document.addEventListener("pointerdown", function once() {
    if (v.paused) tryPlay();
    document.removeEventListener("pointerdown", once);
  }, { passive: true });
  tryPlay();
})();
