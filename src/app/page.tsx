import Home from "@/components/home";
import { Suspense } from "react";
export default function Page() {
  return (
    <Suspense fallback={<p>Loading workspace…</p>}>
      <Home />
    </Suspense>
  );
}
