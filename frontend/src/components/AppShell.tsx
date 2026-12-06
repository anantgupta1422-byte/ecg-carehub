// App shell — sticky navbar + left-aligned page container with a soft entrance motion.
import type { ReactNode } from "react";
import { motion } from "motion/react";
import Navbar from "@/components/Navbar";

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-background">
      <Navbar />
      <motion.main
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="w-full max-w-[1440px] px-4 pb-16 pt-6 sm:px-6"
      >
        {children}
      </motion.main>
    </div>
  );
}
