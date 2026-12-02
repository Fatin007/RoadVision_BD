"use client";

import Link from "next/link";

import { useLang } from "@/lib/i18n";

// Keep this in step with what the code really does (webapp/server/app/*, webapp/db/migrations/*).
type Section = { h: string; p?: string; items?: string[] };

const TEXT: Record<"en" | "bn", { title: string; updated: string; intro: string; sections: Section[] }> = {
  en: {
    title: "Privacy",
    updated: "Beta version · last updated 2 December 2026",
    intro:
      "RoadVision BD is a test (beta) version. This page explains, in plain words, what happens to the photos and information you send.",
    sections: [
      {
        h: "What we store",
        items: [
          "Your email address, so you can sign in. It is never shown on the site and never sent to any authority.",
          "For each report: where the pothole is (and how that was found: photo GPS, phone GPS or a pin you placed), when it was taken and sent, and the processed images: the photo and five processing steps.",
          "Videos are never stored. The server picks the best frame and deletes the video right away.",
          "Feedback you send: the message, the page you were on, the language and your browser type, and your account if you were signed in.",
          "Our server logs record which page was requested and how long it took, with a shortened account number. They don't record your IP address.",
          "Your language choice is kept only on your device.",
        ],
      },
      {
        h: "What anyone can see",
        items: [
          "Finished reports are public: the images, the location on the map, the date and the detection results. Your name and email are not shown.",
          "Public images are re-created by our server, which removes the hidden data in photo files (EXIF: GPS position, phone model, settings).",
          "Faces and number plates are not blurred yet. Please photograph the road, not people.",
          "Photos where no pothole was found are not stored and not shown.",
        ],
      },
      {
        h: "Who receives it",
        items: [
          "The responsible authority (city corporation or upazila) may receive a daily email listing new potholes in its area, with their location and photos. During the beta, these emails only go to our own test inbox.",
          "Services that run the site for us: Supabase (database and sign-in), Cloudinary (images), Resend (emails) and Cloudflare (the connection used during testing). They keep their own technical logs, which can include IP addresses.",
          "We don't sell or share your information with anyone else, and there are no ads or trackers.",
        ],
      },
      {
        h: "Deleting your data",
        items: [
          "One report: open it and choose “Delete this report”. The report and its images are deleted for good.",
          "Everything: go to My reports and choose “Delete my account”. Your account, all your reports and all their images are deleted.",
          "Moderators may remove reports that aren't of a road, or that misuse the site.",
        ],
      },
      {
        h: "Questions",
        p: "Use the Feedback button at the bottom of any page.",
      },
    ],
  },
  bn: {
    title: "গোপনীয়তা",
    updated: "পরীক্ষামূলক সংস্করণ · সর্বশেষ হালনাগাদ ২ ডিসেম্বর ২০২৬",
    intro:
      "RoadVision BD একটি পরীক্ষামূলক (বেটা) সংস্করণ। আপনার পাঠানো ছবি ও তথ্যের কী হয়, এই পাতায় তা সহজ ভাষায় বলা আছে।",
    sections: [
      {
        h: "আমরা কী সংরক্ষণ করি",
        items: [
          "আপনার ইমেইল ঠিকানা, যাতে আপনি সাইন ইন করতে পারেন। এটি সাইটে কখনো দেখানো হয় না এবং কোনো কর্তৃপক্ষকে পাঠানো হয় না।",
          "প্রতিটি রিপোর্টের জন্য: গর্তটি কোথায় (এবং সেটি কীভাবে জানা গেছে: ছবির জিপিএস, ফোনের জিপিএস বা আপনার বসানো পিন), কখন ছবি তোলা ও পাঠানো হয়েছে, আর প্রক্রিয়াকৃত ছবিগুলো: মূল ছবি ও প্রক্রিয়াকরণের পাঁচটি ধাপ।",
          "ভিডিও কখনো সংরক্ষণ করা হয় না। সার্ভার সবচেয়ে ভালো ফ্রেমটি বেছে নিয়ে সঙ্গে সঙ্গে ভিডিওটি মুছে ফেলে।",
          "আপনার পাঠানো মতামত: বার্তাটি, আপনি কোন পাতায় ছিলেন, ভাষা ও ব্রাউজারের ধরন, আর সাইন ইন করা থাকলে আপনার অ্যাকাউন্ট।",
          "আমাদের সার্ভারের লগে থাকে কোন পাতা চাওয়া হয়েছে ও কত সময় লেগেছে, সঙ্গে সংক্ষিপ্ত অ্যাকাউন্ট নম্বর। আপনার আইপি ঠিকানা রাখা হয় না।",
          "আপনার বেছে নেওয়া ভাষা শুধু আপনার ডিভাইসেই থাকে।",
        ],
      },
      {
        h: "সবাই কী দেখতে পায়",
        items: [
          "সম্পন্ন রিপোর্ট সবার জন্য উন্মুক্ত: ছবি, মানচিত্রে অবস্থান, তারিখ ও শনাক্তকরণের ফলাফল। আপনার নাম বা ইমেইল দেখানো হয় না।",
          "উন্মুক্ত ছবিগুলো আমাদের সার্ভার নতুন করে তৈরি করে, ফলে ছবির ফাইলের লুকানো তথ্য (EXIF: জিপিএস অবস্থান, ফোনের মডেল, সেটিংস) মুছে যায়।",
          "মুখ ও গাড়ির নম্বর প্লেট এখনো ঝাপসা করা হয় না। অনুগ্রহ করে মানুষের নয়, রাস্তার ছবি তুলুন।",
          "যেসব ছবিতে গর্ত পাওয়া যায়নি, সেগুলো সংরক্ষণ বা দেখানো হয় না।",
        ],
      },
      {
        h: "কারা এই তথ্য পায়",
        items: [
          "দায়িত্বপ্রাপ্ত কর্তৃপক্ষ (সিটি কর্পোরেশন বা উপজেলা) তাদের এলাকার নতুন গর্তের তালিকা, অবস্থান ও ছবিসহ দৈনিক একটি ইমেইল পেতে পারে। পরীক্ষামূলক পর্যায়ে এই ইমেইল শুধু আমাদের নিজেদের পরীক্ষার ইনবক্সে যায়।",
          "যেসব সেবা আমাদের হয়ে সাইটটি চালায়: Supabase (ডেটাবেস ও সাইন ইন), Cloudinary (ছবি), Resend (ইমেইল) ও Cloudflare (পরীক্ষার সময় ব্যবহৃত সংযোগ)। তারা নিজেদের কারিগরি লগ রাখে, যাতে আইপি ঠিকানা থাকতে পারে।",
          "আমরা আপনার তথ্য বিক্রি করি না বা অন্য কাউকে দিই না, এবং সাইটে কোনো বিজ্ঞাপন বা ট্র্যাকার নেই।",
        ],
      },
      {
        h: "আপনার তথ্য মুছে ফেলা",
        items: [
          "একটি রিপোর্ট: রিপোর্টটি খুলে “এই রিপোর্টটি মুছুন” বেছে নিন। রিপোর্ট ও এর ছবিগুলো স্থায়ীভাবে মুছে যাবে।",
          "সবকিছু: “আমার রিপোর্ট” পাতায় গিয়ে “আমার অ্যাকাউন্ট মুছুন” বেছে নিন। আপনার অ্যাকাউন্ট, সব রিপোর্ট ও তাদের সব ছবি মুছে যাবে।",
          "রাস্তার ছবি নয় এমন বা সাইটের অপব্যবহার করে এমন রিপোর্ট মডারেটররা সরিয়ে দিতে পারেন।",
        ],
      },
      {
        h: "প্রশ্ন থাকলে",
        p: "যেকোনো পাতার নিচে “মতামত” বোতাম ব্যবহার করুন।",
      },
    ],
  },
};

export default function PrivacyText() {
  const lang = useLang();
  const doc = TEXT[lang];
  return (
    <article className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{doc.title}</h1>
        <p className="text-xs text-faint">{doc.updated}</p>
        <p className="pt-2 text-sm text-muted">{doc.intro}</p>
      </header>
      {doc.sections.map((s) => (
        <section key={s.h} className="space-y-2">
          <h2 className="font-medium">{s.h}</h2>
          {s.p && <p className="text-sm text-muted">{s.p}</p>}
          {s.items && (
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted marker:text-faint">
              {s.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <Link href="/my-reports" className="inline-block text-sm text-accent hover:underline">
        {lang === "bn" ? "আমার রিপোর্ট →" : "My reports →"}
      </Link>
    </article>
  );
}
