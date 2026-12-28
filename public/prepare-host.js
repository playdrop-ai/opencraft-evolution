// In the web player, let the SDK find its runtime while the title downloads.
// The platform adapter joins this script if it is still loading. It alone calls init().
(() => {
  if (parent === window || window.playdrop?.init) return;
  const query = new URLSearchParams(location.search);
  if (!query.has("playdrop_channel") || query.get("playdrop_hostRuntime") === "native") return;
  if (document.getElementById("oc-loading-sdk")) return;
  const script = document.createElement("script");
  script.id = "oc-loading-sdk";
  script.src = "https://assets.playdrop.ai/sdk/playdrop.js";
  script.onload = script.onerror = () => { script.removeAttribute("id"); };
  document.head.appendChild(script);
})();
