import { describe, expect, it } from "vitest";
import { visitorName } from "~/server/visitor";

const name = (value?: string) =>
  visitorName(new Headers(value === undefined ? {} : { "Tailscale-User-Name": value }));

// The encoded names were made by the same function that Tailscale uses, mime.QEncoding.Encode in Go.
describe("the name of a visitor", () => {
  it.each([
    ["Ada Lovelace", "Ada Lovelace"],
    ["=?utf-8?q?Zo=C3=AB_M=C3=BCller?=", "Zoë Müller"],
    ["=?utf-8?q?100%_=3D=3F=5F_=E2=99=AA?=", "100% =?_ ♪"],
    ["=?utf-8?q?=E9=9F=B3=E6=A5=BD=E5=AE=B6?=", "音楽家"],
    [
      "=?utf-8?q?Maximiliane_=C3=9Cberschw=C3=A4nglich-Au=C3=9Fergew=C3=B6hnlich?= =?utf-8?q?_von_und_zu_L=C3=B6wenstein-Wertheim?=",
      "Maximiliane Überschwänglich-Außergewöhnlich von und zu Löwenstein-Wertheim",
    ],
  ])("%s is %s", (header, expected) => {
    expect(name(header)).toBe(expected);
  });

  it("is unknown without Tailscale, such as on a computer that's used for development", () => {
    expect(name()).toBeUndefined();
    expect(name(" ")).toBeUndefined();
  });

  it("stays as it is if it can't be decoded", () => {
    expect(name("=?utf-8?q?=FF=FE?=")).toBe("=?utf-8?q?=FF=FE?=");
  });
});
