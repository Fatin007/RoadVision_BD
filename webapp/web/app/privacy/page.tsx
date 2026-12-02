import type { Metadata } from "next";

import PrivacyText from "./privacy-text";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What RoadVision BD stores, what is public, who receives it, and how to delete your data.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <PrivacyText />
    </main>
  );
}
