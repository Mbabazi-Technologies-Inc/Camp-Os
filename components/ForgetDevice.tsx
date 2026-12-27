"use client";

import { useEffect } from "react";

/** On the sign-in page: a signed-out device stops getting the last person's notifications. */
export function ForgetDevice() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager?.getSubscription())
      .then((subscription) => subscription?.unsubscribe())
      .catch(() => {
        // Nothing to forget.
      });
  }, []);
  return null;
}
