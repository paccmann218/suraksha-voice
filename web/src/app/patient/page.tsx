"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Old link: the emergency page is /sos now. */
export default function PatientRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/sos"), [router]);
  return null;
}
