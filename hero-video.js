/* 德育银行 · 首屏动态插画视频控制
   - 视频就绪后淡入（.is-playing）
   - 循环结束前短暂淡出到静态底图（.is-fading），掩盖首尾帧差异
   - 系统开启“减少动态效果”时不播放，保留静态底图
   （CSP 仅允许同源脚本，故放在外部 JS，不用内联脚本） */
(function () {
  var v = document.getElementById("hero-video");
  if (!v) return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { v.removeAttribute("autoplay"); v.pause(); v.style.display = "none"; return; }
  v.addEventListener("playing", function () { v.classList.add("is-playing"); });
  v.addEventListener("timeupdate", function () {
    var d = v.duration || 8;
    if (d - v.currentTime < 0.28) v.classList.add("is-fading");
    else v.classList.remove("is-fading");
  });
  var p = v.play && v.play();
  if (p && p.catch) p.catch(function () {});
})();
