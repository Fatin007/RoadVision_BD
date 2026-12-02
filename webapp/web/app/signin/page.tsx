import type { Metadata } from "next";
import { Suspense } from "react";

import SignInForm from "./signin-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
      <Suspense>
        <SignInForm />
      </Suspense>
    </main>
  );
}
