/* cbot website chat widget embed. Usage:
   <script src="https://your-domain.example/cbot-widget.js" data-shop="demo" async></script>
   Opens the cbot widget page in a small iframe panel. AI disclosure is shown
   inside the widget. No tracking cookies are set by this script. */
(function () {
  var script = document.currentScript;
  var origin = script ? new URL(script.src).origin : window.location.origin;
  var shop = (script && script.getAttribute("data-shop")) || "demo";
  var btn = document.createElement("button");
  btn.textContent = "Chat with us";
  btn.setAttribute("aria-label", "Open cbot AI chat");
  btn.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:99999;border:0;border-radius:999px;padding:12px 18px;background:#175c3a;color:#fff;font:600 14px system-ui;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25)";
  var frame = document.createElement("iframe");
  frame.title = "cbot AI chat";
  frame.src = origin + "/widget?shop=" + encodeURIComponent(shop);
  frame.style.cssText = "position:fixed;right:16px;bottom:72px;z-index:99999;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100vh - 96px));border:1px solid #ddd2bd;border-radius:20px;background:#fffdf7;display:none;box-shadow:0 16px 40px rgba(0,0,0,.25)";
  btn.addEventListener("click", function () {
    frame.style.display = frame.style.display === "none" ? "block" : "none";
  });
  document.body.appendChild(frame);
  document.body.appendChild(btn);
})();
