import { useEffect, useState } from "react";
import { getApi } from "../api";
import { Button, Dialog, ProgressBar } from "../components";

/** 計算中。很快就算完時不顯示，免得畫面閃一下。 */
export function RunDialog() {
  const [shown, setShown] = useState(false);
  const [progress, setProgress] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    const delay = setTimeout(() => setShown(true), 400);
    const poll = setInterval(async () => {
      try {
        setProgress(await (await getApi()).run_progress());
      } catch {
        // 進度只是參考，問不到就維持原樣
      }
    }, 250);
    return () => {
      clearTimeout(delay);
      clearInterval(poll);
    };
  }, []);
  if (!shown) return null;
  return (
    <Dialog
      title="正在計算"
      actions={
        <Button
          disabled={cancelling}
          onClick={async () => {
            setCancelling(true);
            await (await getApi()).cancel_run();
          }}
        >
          {cancelling ? "正在取消" : "取消"}
        </Button>
      }
    >
      <ProgressBar value={progress} label="計算進度" />
    </Dialog>
  );
}
