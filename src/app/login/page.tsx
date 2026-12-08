import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const failed = sp.error === "link";
  return (
    <>
      {failed && <p className="mb-4 text-sm text-bad">That sign-in link didn’t work or has expired. Request a new one.</p>}
      <LoginForm next={next} />
    </>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="grid min-h-screen place-items-center bg-side px-4">
      <div className="w-full max-w-sm rounded-3xl border border-line bg-bg p-8">
        <Image src="/smb-logo.png" alt="Start My Business" width={180} height={22} className="logo-plate mb-8 h-auto" priority />
        <h1 className="text-2xl font-extrabold tracking-tight">Sign in</h1>
        <p className="mb-6 mt-1 text-muted">We’ll email you a link. No password needed.</p>
        <Suspense>
          <Form searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
