"use client";
import dynamic from "next/dynamic";

const App = dynamic(() => import("../client/ui/App"), {
  ssr: false,
  loading: () => <div className="screen bgfx"><div className="muted">Kül Hattı yükleniyor…</div></div>,
});

export default function Page() {
  return <App />;
}
