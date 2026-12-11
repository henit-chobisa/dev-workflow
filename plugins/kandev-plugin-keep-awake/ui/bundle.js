// Keep Mac awake: one cup button in the board top bar.
//   Cup with steam = the Mac stays awake while Kandev runs (the default).
//   Grey cup       = the Mac sleeps as it normally would.
// The server runs caffeinate; this only shows and flips the choice.
const PLUGIN_ID = "kandev-plugin-keep-awake";

function api(host, key, body) {
  const init = body === undefined ? { method: "GET" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  return host.api.fetch("webhooks/" + key, init).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "request failed");
    return d;
  });
}

const TIP_ON = "Keeping your Mac awake · click to allow sleep";
const TIP_OFF = "Mac can sleep · click to keep it awake";

function makeButton(host) {
  const h = host.jsx;
  const React = host.React;
  return function KeepAwakeButton() {
    const [s, setS] = React.useState(null);
    const [hover, setHover] = React.useState(false);
    React.useEffect(() => {
      let live = true;
      const load = () => api(host, "status").then((d) => { if (live) setS(d); }).catch(() => {});
      load();
      const t = setInterval(load, 60000);
      return () => { live = false; clearInterval(t); };
    }, []);
    if (!s || !s.supported) return null;
    const on = s.on;
    const flip = () => {
      setS({ ...s, on: !on });
      api(host, "set", { on: !on }).then(setS).catch(() => setS(s));
    };
    const tip = s.error ? "Could not keep the Mac awake: " + s.error : on ? TIP_ON : TIP_OFF;
    return h("button", {
      type: "button",
      "aria-pressed": on,
      "aria-label": tip,
      title: tip,
      onClick: flip,
      onMouseEnter: () => setHover(true),
      onMouseLeave: () => setHover(false),
      style: {
        width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center",
        border: "none", borderRadius: 6, padding: 0, cursor: "pointer",
        background: on || hover ? "var(--muted)" : "transparent",
        color: on ? "var(--foreground)" : "var(--muted-foreground)",
        opacity: on ? 1 : 0.7,
      },
    }, h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.4, "aria-hidden": true },
      on ? h("path", { d: "M5.5 1.8c-.6.7.6 1.3 0 2M8.5 1.8c-.6.7.6 1.3 0 2" }) : null,
      h("path", { d: "M2.5 6h9v4a3.5 3.5 0 0 1-3.5 3.5h-2A3.5 3.5 0 0 1 2.5 10V6Z" }),
      h("path", { d: "M11.5 7.2h1a1.6 1.6 0 0 1 0 3.2h-1.2" })));
  };
}

window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry, host) {
    registry.registerComponent("main-top-bar", makeButton(host));
  },
  destroy() {},
});
