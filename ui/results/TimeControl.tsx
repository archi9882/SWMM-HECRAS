import { useEffect, useState } from "react";
import { Button, Slider } from "../components";
import { minute } from "./format";
import styles from "./results.module.css";

const PLAY_MS = 12_000;

export interface Clock {
  time_s: number;
  /** 使用者自己選時間，播放會停下來。 */
  seek(time_s: number): void;
  playing: boolean;
  toggle(): void;
}

/** 動畫的時間。不管模擬多長，播一遍約 12 秒。 */
export function useClock(end_s: number, start_s: number): Clock {
  const [time_s, setTime] = useState(start_s);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const passed = now - last;
      last = now;
      setTime((t) => Math.min(end_s, t + (passed / PLAY_MS) * end_s));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, end_s]);

  useEffect(() => {
    if (time_s >= end_s) setPlaying(false);
  }, [time_s, end_s]);

  return {
    time_s,
    seek(t) {
      setPlaying(false);
      setTime(t);
    },
    playing,
    toggle() {
      if (!playing && time_s >= end_s) setTime(0);
      setPlaying(!playing);
    },
  };
}

export function TimeControl({
  clock,
  times_s,
  index,
}: {
  clock: Clock;
  times_s: number[];
  /** 圖上顯示的是第幾筆。 */
  index: number;
}) {
  return (
    <div className={styles.clock}>
      <Button variant="tonal" icon={clock.playing ? "pause" : "play"} onClick={clock.toggle}>
        {clock.playing ? "暫停" : "播放"}
      </Button>
      <Slider
        label="下雨後"
        value={clock.time_s}
        min={0}
        max={times_s.at(-1) ?? 0}
        step={60}
        format={() => minute(times_s[index])}
        onChange={clock.seek}
      />
    </div>
  );
}
