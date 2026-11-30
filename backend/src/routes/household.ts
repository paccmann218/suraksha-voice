import { Router } from "express";
import { householdStore } from "../household/store.js";
import type { Contact, Profile } from "../household/types.js";
import { callContact, messageContact } from "../services/calls.js";
import { sendError } from "./api.js";

export const householdRouter = Router();

householdRouter.get("/", (_req, res) => {
  const h = householdStore.get();
  res.json({ profile: h.profile, contacts: householdStore.contacts() });
});

householdRouter.put("/profile", (req, res) => {
  try {
    res.json(householdStore.updateProfile(req.body as Partial<Profile>));
  } catch (err) {
    sendError(res, err, 400);
  }
});

householdRouter.put("/contacts", (req, res) => {
  if (!Array.isArray(req.body?.contacts)) {
    res.status(400).json({ error: "bad_request", message: "contacts[] required" });
    return;
  }
  try {
    res.json(householdStore.replaceContacts(req.body.contacts as Contact[]));
  } catch (err) {
    sendError(res, err, 400);
  }
});

/** Explicit demo reset: the only way live data is discarded. */
householdRouter.post("/reset-demo", (_req, res) => {
  res.json(householdStore.resetToSeed());
});

/** POST /api/household/calls { contact_id, mode: bridge|message, message? } */
householdRouter.post("/calls", async (req, res) => {
  try {
    res.json(await callContact(String(req.body?.contact_id ?? ""), req.body?.mode === "message" ? "message" : "bridge", req.body?.message));
  } catch (err) {
    sendError(res, err, 400);
  }
});

householdRouter.post("/messages", async (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "text_required", message: "text required" });
    return;
  }
  try {
    res.json(await messageContact(String(req.body?.contact_id ?? ""), text));
  } catch (err) {
    sendError(res, err, 400);
  }
});
