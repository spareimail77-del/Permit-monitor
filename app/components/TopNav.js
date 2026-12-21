"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FORMS, FORM_GROUPS } from "../../lib/forms/registry";
import "./forms.css";

// The main navigation in the top bar: Dashboard, Permits and (for everyone but a guest) Forms.
// On a wide screen Forms opens a small menu under the button; on a phone the links fold into
// the menu button and Forms opens its list inline. "+ New permit" is not here any more:
// it is on the Permits page.
export default function TopNav({ canForms = false }) {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false); // the phone menu
  const [formsOpen, setFormsOpen] = useState(false);
  const navRef = useRef(null);
  const buttonRef = useRef(null);
  const formsBtnRef = useRef(null);

  // Close everything after every page change.
  useEffect(() => {
    setOpen(false);
    setFormsOpen(false);
  }, [pathname]);

  // While open: Esc closes (and returns focus to the button); a click elsewhere closes.
  useEffect(() => {
    if (!open && !formsOpen) return undefined;
    function onKey(e) {
      if (e.key !== "Escape") return;
      if (formsOpen) {
        setFormsOpen(false);
        formsBtnRef.current?.focus();
      } else {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    function onDown(e) {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setOpen(false);
        setFormsOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, formsOpen]);

  // The icons only show in the phone menu (CSS hides them on a wide screen).
  const items = [
    { href: "/", label: "Dashboard", icon: "M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z", active: pathname === "/" },
    {
      href: "/permits",
      label: "Permits",
      icon: "M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h4",
      active: pathname === "/permits" || pathname.startsWith("/permits/"),
    },
  ];
  const Icon = ({ d }) => (
    <svg className="topnav__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
  const formsActive = pathname === "/forms" || pathname.startsWith("/forms/");

  return (
    <nav className="topnav" aria-label="Main" ref={navRef}>
      <button
        type="button"
        ref={buttonRef}
        className="topnav__toggle"
        aria-expanded={open}
        aria-controls="topnav-list"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {/* Phone only: dims the page behind the open menu; a tap on it closes the menu. */}
      <div className={open ? "topnav__backdrop is-open" : "topnav__backdrop"} onClick={() => setOpen(false)} aria-hidden="true" />
      <ul id="topnav-list" className={open ? "topnav__list is-open" : "topnav__list"}>
        {items.map((it) => (
          <li key={it.href}>
            <Link href={it.href} className="topnav__link" aria-current={it.active ? "page" : undefined}>
              <Icon d={it.icon} />
              {it.label}
            </Link>
          </li>
        ))}
        {canForms && (
          <li className="topnav__item--forms">
            <button
              type="button"
              ref={formsBtnRef}
              className="topnav__link topnav__link--btn"
              aria-expanded={formsOpen}
              aria-haspopup="true"
              aria-controls="topnav-forms"
              aria-current={formsActive ? "page" : undefined}
              onClick={() => setFormsOpen((v) => !v)}
            >
              <Icon d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3" />
              Forms
              <svg className="topnav__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {formsOpen && (
              <ul id="topnav-forms" className="topnav__sub">
                {FORM_GROUPS.map((group) => (
                  <li key={group.key}>
                    <div className="topnav__subhead">{group.label}</div>
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                      {group.forms.map((key) => (
                        <li key={key}>
                          <Link href={`/forms/${FORMS[key].slug}`} className="topnav__sublink" aria-current={pathname === `/forms/${FORMS[key].slug}` ? "page" : undefined}>
                            {FORMS[key].title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
                <li className="topnav__subsep" aria-hidden="true" />
                <li>
                  <Link href="/forms" className="topnav__sublink" aria-current={pathname === "/forms" ? "page" : undefined}>
                    All forms <span aria-hidden="true">→</span>
                  </Link>
                </li>
              </ul>
            )}
          </li>
        )}
      </ul>
    </nav>
  );
}
