import { describe, expect, it } from "vitest";
import { basicIntent, matchPhoneField, matchSurfaceAction } from "../src/agent/basic.js";
import { type Surface, validateUiAction } from "../src/agent/surface.js";

const surface: Surface = {
  route: "/profile",
  title: "Profile",
  fields: [
    { id: "age", label: "Age", type: "number", min: 40, max: 110 },
    { id: "language", label: "Language", type: "choice", options: ["hi-IN", "en-IN"] },
  ],
  actions: [{ id: "save_profile", label: "Save" }],
};

describe("action validation", () => {
  it("keeps valid actions and drops invented ones", () => {
    expect(validateUiAction({ type: "set_field", id: "age", value: "72" }, surface)).toEqual({ type: "set_field", id: "age", value: 72 });
    expect(validateUiAction({ type: "set_field", id: "age", value: "7" }, surface)).toBeNull();
    expect(validateUiAction({ type: "set_field", id: "nope", value: "x" }, surface)).toBeNull();
    expect(validateUiAction({ type: "set_field", id: "language", value: "HI-IN" }, surface)).toEqual({ type: "set_field", id: "language", value: "hi-IN" });
    expect(validateUiAction({ type: "click", id: "delete_everything" }, surface)).toBeNull();
    expect(validateUiAction({ type: "navigate", route: "/doctor" }, surface)).not.toBeNull();
    expect(validateUiAction({ type: "navigate", route: "/admin" }, surface)).toBeNull();
  });
});

describe("on-page control without an AI key", () => {
  const doctor: Surface = {
    route: "/doctor",
    title: "Dashboard",
    actions: [
      { id: "call_rahul", label: "Call Rahul (son)" },
      { id: "read_report", label: "Read the pre-visit report aloud" },
      { id: "reset_demo", label: "Reset demo data" },
    ],
  };
  const profile: Surface = {
    route: "/profile",
    title: "Profile",
    fields: [{ id: "contact_rahul_phone", label: "Rahul phone", type: "text" }, { id: "phone", label: "Her phone", type: "text" }],
    actions: [{ id: "save_profile", label: "Save the profile and contacts" }],
  };
  it("presses the button that matches what was said, in Hindi or English", () => {
    expect(matchSurfaceAction("read the report", doctor)).toEqual({ type: "click", id: "read_report" });
    expect(matchSurfaceAction("report sunao", doctor)).toEqual({ type: "click", id: "read_report" });
    expect(matchSurfaceAction("save kar do", profile)).toEqual({ type: "click", id: "save_profile" });
    expect(matchSurfaceAction("aaj mausam kaisa hai", doctor)).toBeNull();
  });
  it("fills a contact's phone from a spoken number", () => {
    expect(matchPhoneField("Rahul ka number 98450 12345 hai", profile)).toEqual({ type: "set_field", id: "contact_rahul_phone", value: "+919845012345" });
    expect(matchPhoneField("mera number 9876543210", profile)).toEqual({ type: "set_field", id: "phone", value: "+919876543210" });
  });
});

describe("basic commands (no AI key)", () => {
  it("navigates and calls in Hindi and English", () => {
    expect(basicIntent("open check-in")).toEqual({ kind: "navigate", route: "/checkin" });
    expect(basicIntent("doctor wala page dikhao")).toEqual({ kind: "navigate", route: "/doctor" });
    expect(basicIntent("start my check-in")).toEqual({ kind: "start_checkin" });
    expect(basicIntent("Priya ko phone lagao")).toMatchObject({ kind: "call", contact: { id: "priya" } });
    expect(basicIntent("beti ko call karo")).toMatchObject({ kind: "call", contact: { id: "priya" } });
  });
});
