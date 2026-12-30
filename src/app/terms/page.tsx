import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import Wordmark from "@/components/Wordmark";
import { ButtonLink } from "@/components/ui";

export const metadata: Metadata = { title: "Terms of service · valette", description: "The rules for using valette." };

const linkClass = "font-semibold underline underline-offset-2";
const mail = <a className={linkClass} href="mailto:hello@myvalette.com">hello@myvalette.com</a>;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 text-stone-700">
      <h2 className="font-display text-xl font-bold text-stone-900">{title}</h2>
      {children}
    </section>
  );
}

// Plain-language terms. Drafted 2026-12-25; have a lawyer review them, and add the company name and governing law, before a public launch.
export default function TermsPage() {
  return (
    <div className="min-h-dvh bg-ground text-stone-900">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <Link href="/" aria-label="valette home" className="rounded-full">
          <Wordmark size={24} />
        </Link>
        <ButtonLink href="/login" variant="secondary" size="sm">
          Sign in
        </ButtonLink>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-20 pt-6 leading-relaxed">
        <div className="max-w-[65ch] space-y-8">
          <div className="space-y-2">
            <h1 className="font-display text-[28px] font-extrabold leading-[1.05] tracking-[-0.03em]">terms of service</h1>
            <p className="text-stone-500">Last updated December 30, 2026</p>
          </div>
          <p className="text-stone-700">
            These terms are the agreement between you and Valette (&ldquo;we&rdquo;, &ldquo;us&rdquo;) for using myvalette.com, the Valette app and our Chrome extension. By using Valette you agree to them. If you don&apos;t agree, please don&apos;t use it. Our <Link className={linkClass} href="/privacy">privacy page</Link> explains what we do with your information.
          </p>

          <Part title="Who can use Valette">
            <ul className="list-disc space-y-1 pl-5">
              <li>You must be 18 or older.</li>
              <li>Valette is invite-only for now. Your invite is for you, so please don&apos;t share your account.</li>
              <li>Keep your sign-in details safe, and tell us at {mail} if you think someone else has used your account.</li>
            </ul>
          </Part>

          <Part title="What Valette does">
            <p>Valette suggests outfits, checks products and pieces against your colors and closet, watches prices and helps you keep track of what you own. We&apos;re still building it, so features may change, pause or go away.</p>
          </Part>

          <Part title="Suggestions are style advice">
            <ul className="list-disc space-y-1 pl-5">
              <li>Much of what Valette tells you is written by AI. It can be wrong about color, fit, fabric, sizing, price or whether something is in stock.</li>
              <li>Check the store&apos;s own page before you buy. What you buy and wear is your decision.</li>
              <li>See it on me makes an AI picture. It shows the idea of an outfit, not how it will really fit.</li>
              <li>Make my photos makes AI pictures of you from your own photos. They can get details of your face, body or what you wear wrong, so check them before you save them.</li>
            </ul>
          </Part>

          <Part title="Stores and other services">
            <p>We link to stores but don&apos;t sell their products. Your purchase, delivery, return or refund is between you and the store. Stores and services you connect, such as Gmail, have their own terms.</p>
          </Part>

          <Part title="Connecting Gmail">
            <p>This is optional. If you connect Gmail, you allow us to read your order emails to find clothes you bought, as the <Link className={linkClass} href="/privacy">privacy page</Link> describes. Only connect a mailbox that belongs to you. You can disconnect at any time on your Profile.</p>
          </Part>

          <Part title="Your photos and content">
            <ul className="list-disc space-y-1 pl-5">
              <li>What you add to Valette stays yours. You allow us to store, copy, resize and process it, and to share it with the services that help us run Valette, only so we can provide Valette to you.</li>
              <li>Only add photos and content you have the right to use. Don&apos;t upload photos of other people without their permission, or any photo of someone under 18.</li>
              <li>Make my photos is only for photos of yourself, with nobody else in them. We delete the photos you add there as the <Link className={linkClass} href="/privacy">privacy page</Link> describes.</li>
              <li>If you share a look by link, anyone with that link can see it until it closes.</li>
            </ul>
          </Part>

          <Part title="Please don&rsquo;t">
            <ul className="list-disc space-y-1 pl-5">
              <li>Break the law, or harm, harass or impersonate anyone.</li>
              <li>Use See it on me or any other feature to make pictures of someone who hasn&apos;t agreed.</li>
              <li>Try to get into other people&apos;s accounts or data, get around our limits, or disrupt the service.</li>
              <li>Copy, resell or scrape Valette, or use bots on it, without our written permission.</li>
            </ul>
          </Part>

          <Part title="Price">
            <p>Valette is free during early access, with daily limits on AI features. If we start charging, we&apos;ll tell you well ahead, and you won&apos;t pay anything unless you choose to.</p>
          </Part>

          <Part title="What&rsquo;s ours">
            <p>The Valette name, design and software belong to us or the people who license them to us. You may use them only to use Valette. If you send us ideas or feedback, we may use them without owing you anything.</p>
          </Part>

          <Part title="Ending your account">
            <p>You can stop at any time. To delete your account, email {mail} and we&apos;ll remove your data within 30 days. We may pause or close an account that breaks these terms or puts others at risk. We&apos;ll tell you why when we can. If we shut Valette down, we&apos;ll try to give you notice and time to save what you need.</p>
          </Part>

          <Part title="No guarantees">
            <p>We work to keep Valette useful and running, but we provide it &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. As far as the law allows, we make no promises, stated or implied, that it will be accurate, uninterrupted, error-free or right for a particular purpose. Keep your own copy of any photo you can&apos;t afford to lose.</p>
          </Part>

          <Part title="Limits on what we owe">
            <p>As far as the law allows, we aren&apos;t responsible for indirect or knock-on losses, such as lost profits, lost data, or purchases you regret. If we do owe you something, the total is limited to US$100 or what you paid us in the last 12 months, whichever is more.</p>
            <p>Some places don&apos;t allow these limits, so parts may not apply to you. Nothing here takes away rights the law says you can&apos;t give up.</p>
          </Part>

          <Part title="Changes to these terms">
            <p>If we change these terms in a way that matters, we&apos;ll update the date above and email you before the change takes effect. If you keep using Valette after that, the new terms apply.</p>
          </Part>

          <Part title="Other things">
            <p>If part of these terms can&apos;t be enforced, the rest still applies. If we don&apos;t enforce something right away, we can still do it later. If there&apos;s a problem, please email us first so we can try to sort it out.</p>
          </Part>

          <Part title="Contact">
            <p>Questions? Email {mail}.</p>
          </Part>
        </div>
      </main>
    </div>
  );
}
