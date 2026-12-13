import { api, type Config } from "./api";
type Bridge = {
  initData?: string;
  ready?: () => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (fn: () => void) => void;
    offClick: (fn: () => void) => void;
  };
};
declare global {
  interface Window {
    Telegram?: { WebApp?: Bridge };
    WebApp?: Bridge;
  }
}
function load(src: string) {
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = reject;
    document.head.append(s);
  });
}
export async function platform(c: Config) {
  const hash = new URLSearchParams(location.hash.slice(1));
  let bridge: Bridge | undefined,
    channel = "web";
  if (c.telegram && hash.has("tgWebAppData")) {
    if (!window.Telegram?.WebApp)
      await load("https://telegram.org/js/telegram-web-app.js?65");
    channel = "telegram";
    bridge = window.Telegram?.WebApp;
  } else if (c.max && hash.has("WebAppData")) {
    if (!window.WebApp) await load("https://st.max.ru/js/max-web-app.js");
    channel = "max";
    bridge = window.WebApp;
  }
  bridge?.ready?.();
  return {
    channel,
    async login() {
      if (channel === "web" && c.dev) return api("/auth/dev", {});
      if (!bridge?.initData) throw new Error("bridge unavailable");
      return api("/auth/" + channel, { initData: bridge.initData });
    },
    back(fn: () => void) {
      const button = bridge?.BackButton;
      if (!button?.onClick || !button.offClick) return;
      button.onClick(fn);
      button.show();
      return () => {
        button.offClick(fn);
        button.hide();
      };
    },
  };
}
