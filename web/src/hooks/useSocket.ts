"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { wsUrl } from "@/lib/runtime";

/**
 * Reconnecting WebSocket with an outbound queue (messages sent while
 * reconnecting are delivered once the socket opens, not silently dropped).
 */
export function useSocket<In, Out>(path: "/ws" | "/care", hello: Out | null, onMessage: (msg: In) => void) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const queue = useRef<string[]>([]);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const helloRef = useRef(hello);
  helloRef.current = hello;

  const send = useCallback((msg: Out) => {
    const raw = JSON.stringify(msg);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(raw);
    else queue.current.push(raw);
  }, []);

  useEffect(() => {
    let disposed = false;
    let retry = 0;
    let timer: number | undefined;
    let active: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(wsUrl(path));
      active = ws;
      wsRef.current = ws;
      ws.onopen = () => {
        if (ws !== active) return;
        retry = 0;
        setConnected(true);
        if (helloRef.current) ws.send(JSON.stringify(helloRef.current));
        for (const raw of queue.current.splice(0)) ws.send(raw);
      };
      ws.onmessage = (ev) => {
        if (ws !== active) return;
        try {
          handler.current(JSON.parse(String(ev.data)) as In);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        if (ws !== active) return;
        setConnected(false);
        if (disposed) return;
        timer = window.setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
      };
    };
    connect();
    return () => {
      disposed = true;
      if (timer) window.clearTimeout(timer);
      const s = active;
      active = null;
      s?.close();
    };
  }, [path]);

  return { connected, send };
}
