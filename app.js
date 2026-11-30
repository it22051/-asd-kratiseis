"use strict";

const rooms = [
  { id: "a2", name: "Αίθουσα Α2", floor: "1ος όροφος", capacity: 4 },
  { id: "b1", name: "Αίθουσα Β1", floor: "2ος όροφος", capacity: 8 },
  { id: "a3", name: "Αίθουσα Α3", floor: "1ος όροφος", capacity: 4 }
];
const demoBookings = [
  { room: "a2", start: "12:00", end: "13:00" },
  { room: "b1", start: "12:00", end: "13:00" }
];
const storageKey = "library-study-bookings";
const criteria = ["date", "start", "end", "people"];
const byId = (id) => document.getElementById(id);
let demoMode = false;

function validate({ date, start, end, people }) {
  const errors = {};
  const parsed = new Date(String(date) + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    errors.date = "Επίλεξε έγκυρη ημερομηνία.";
  }
  const timeFormat = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!timeFormat.test(start)) errors.start = "Επίλεξε ώρα έναρξης.";
  if (!timeFormat.test(end)) errors.end = "Επίλεξε ώρα λήξης.";
  if (!errors.start && !errors.end && end <= start) errors.end = "Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.";
  if (!/^[1-8]$/.test(people)) errors.people = "Πληκτρολόγησε ακέραιο αριθμό από 1 έως 8.";
  return errors;
}

function readBookings() {
  return JSON.parse(localStorage.getItem(storageKey) || "[]");
}

function available(room, selection, saved) {
  return ![...demoBookings, ...saved].some((booking) =>
    booking.room === room &&
    (booking.date === undefined || booking.date === selection.date) &&
    booking.start < selection.end && selection.start < booking.end
  );
}

function pageUrl(path, selection) {
  return path + "?" + new URLSearchParams(selection);
}

async function requestApi(path, options) {
  try {
    const response = await fetch(path, options);
    const body = await response.json();
    return { online: true, ok: response.ok, status: response.status, body };
  } catch {
    return { online: false };
  }
}

function showDemoNotice(target) {
  demoMode = true;
  target.textContent = "Λειτουργία επίδειξης: ο server δεν είναι διαθέσιμος. Οι κρατήσεις αποθηκεύονται μόνο σε αυτόν τον browser.";
}

function setupSearch(selection) {
  const form = byId("search");
  const results = byId("results");
  const title = byId("results-title");
  const status = byId("results-status");
  const alert = byId("search-errors");
  let serial = 0;

  async function search() {
    const ticket = ++serial;
    const values = Object.fromEntries(criteria.map((id) => [id, byId(id).value]));
    const errors = validate(values);
    results.replaceChildren();
    results.hidden = true;
    title.hidden = true;
    status.textContent = "";
    alert.textContent = "";
    for (const id of criteria) {
      byId(id + "-error").textContent = errors[id] || "";
      byId(id).setAttribute("aria-invalid", String(Boolean(errors[id])));
    }
    const firstError = Object.keys(errors)[0];
    if (firstError) { byId(firstError).focus(); return; }

    status.textContent = "Αναζήτηση σε εξέλιξη…";
    const params = new URLSearchParams({ date: values.date, time: values.start, end: values.end });
    const result = await requestApi("/api/rooms?" + params);
    if (ticket !== serial) return;
    let matches;
    if (!result.online) {
      let saved;
      try { saved = readBookings(); }
      catch { alert.textContent = "Δεν ήταν δυνατή η ανάγνωση των κρατήσεων."; return; }
      matches = rooms.filter((r) => r.capacity >= Number(values.people) && available(r.id, values, saved));
      showDemoNotice(alert);
    } else if (!result.ok || !Array.isArray(result.body)) {
      alert.textContent = result.body?.error || "Η αναζήτηση απέτυχε.";
      status.textContent = "";
      return;
    } else {
      demoMode = false;
      matches = result.body.filter((r) => r.free && r.capacity >= Number(values.people));
    }

    for (const room of matches) {
      const item = document.createElement("li");
      const name = document.createElement("h3");
      const details = document.createElement("p");
      const link = document.createElement("a");
      name.textContent = room.name;
      details.textContent = room.floor + " · Χωρητικότητα " + room.capacity + " άτομα";
      link.textContent = "Κράτηση αίθουσας " + room.name.split(" ")[1];
      link.href = pageUrl("kratisi.html", { ...values, room: room.id });
      item.append(name, details, link);
      results.append(item);
    }
    title.hidden = false;
    results.hidden = matches.length === 0;
    status.textContent = matches.length
      ? "Διαθέσιμες αίθουσες: " + matches.length + "."
      : "Δεν βρέθηκαν διαθέσιμες αίθουσες για αυτό το διάστημα και αριθμό ατόμων.";
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); void search(); });
  form.querySelector("button").disabled = false;
  if (Object.keys(validate(selection)).length === 0) {
    for (const id of criteria) byId(id).value = selection[id];
    void search();
  }
}

function setupBooking(selection, roomId) {
  const room = rooms.find((r) => r.id === roomId);
  const error = byId("booking-error");
  const back = byId("back");
  const form = byId("booking-form");
  const confirm = byId("confirm");
  const status = byId("booking-status");
  if (Object.keys(validate(selection)).length) {
    error.textContent = "Επίλεξε ημερομηνία, ώρες και αίθουσα από την αναζήτηση.";
    return;
  }
  back.href = pageUrl("index.html", selection);
  back.textContent = "Επιστροφή στα αποτελέσματα";
  if (!room || room.capacity < Number(selection.people)) {
    error.textContent = "Η αίθουσα δεν είναι έγκυρη ή δεν χωρά αυτόν τον αριθμό ατόμων.";
    return;
  }
  byId("room-name").textContent = room.name;
  byId("booking-date").textContent = new Intl.DateTimeFormat("el-GR", { dateStyle: "full", timeZone: "UTC" })
    .format(new Date(selection.date + "T00:00:00Z"));
  byId("booking-time").textContent = selection.start + "–" + selection.end;
  byId("booking-people").textContent = selection.people;
  byId("booking-details").hidden = false;
  form.hidden = false;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    status.textContent = "";
    const name = byId("booking-name").value.trim();
    const email = byId("booking-email").value.trim();
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      error.textContent = "Συμπλήρωσε ονοματεπώνυμο και έγκυρο email.";
      return;
    }
    confirm.disabled = true;
    const response = await requestApi("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room: room.id, date: selection.date, time: selection.start,
        end: selection.end, name, email })
    });
    if (!response.online) {
      try {
        const saved = readBookings();
        if (!available(room.id, selection, saved)) {
          error.textContent = "Η αίθουσα δεν είναι διαθέσιμη για αυτό το διάστημα.";
          confirm.disabled = false;
          return;
        }
        saved.push({ ...selection, room: room.id });
        localStorage.setItem(storageKey, JSON.stringify(saved));
      } catch {
        error.textContent = "Η δοκιμαστική κράτηση δεν αποθηκεύτηκε.";
        confirm.disabled = false;
        return;
      }
      status.textContent = "Λειτουργία επίδειξης — η δοκιμαστική κράτηση αποθηκεύτηκε μόνο στον browser.";
    } else if (!response.ok) {
      error.textContent = response.body?.error || "Η κράτηση απέτυχε.";
      confirm.disabled = false;
      return;
    } else {
      status.textContent = "Η κράτηση ολοκληρώθηκε. Κωδικός κράτησης: " + response.body.booking_id + ".";
    }
    form.hidden = true;
    back.href = "index.html";
    back.textContent = "Νέα αναζήτηση";
    back.focus();
  });
}

const params = new URLSearchParams(window.location.search);
const selection = Object.fromEntries(criteria.map((id) => [id, params.get(id) || ""]));
if (params.has("date") && !params.has("people")) selection.people = "1";
if (document.body.dataset.page === "search") setupSearch(selection);
else setupBooking(selection, params.get("room"));
