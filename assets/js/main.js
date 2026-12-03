/* ΛUREΛ FITNESS — comportamiento del sitio */
(function () {
  "use strict";

  /* Menú móvil */
  var toggle = document.querySelector(".nav-toggle");
  var links = document.querySelector(".nav-links");
  if (toggle && links) {
    toggle.addEventListener("click", function () {
      var isOpen = links.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });
    links.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () {
        links.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* Año dinámico en el footer */
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });

  /* Galería con lightbox */
  var galleryLinks = document.querySelectorAll(".gallery a[data-full]");
  var lightbox = document.querySelector(".lightbox");
  if (galleryLinks.length && lightbox) {
    var lbImg = lightbox.querySelector("img");
    var lbCaption = lightbox.querySelector(".lightbox-caption");
    var closeBtn = lightbox.querySelector(".lightbox-close");

    /**function openLightbox(link) {
      lbImg.src = link.getAttribute("data-full");
      lbImg.alt = link.querySelector("img").alt || "";
      lbCaption.textContent = link.getAttribute("data-caption") || "";
      lightbox.classList.add("is-open");
      closeBtn.focus();
      document.body.style.overflow = "hidden";
    }
    function closeLightbox() {
      lightbox.classList.remove("is-open");
      lbImg.src = "";
      document.body.style.overflow = "";
    }*/
    function getSafeImageUrl(rawUrl) {
      if (!rawUrl) return "";
      try {
        const parsed = new URL(rawUrl, window.location.href);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          return parsed.href;
        }
      } catch (e) {
        return "";
      }
      return "";
    }

function openLightbox(link) {
  const safeUrl = getSafeImageUrl(link.getAttribute("data-full"));
  if (!safeUrl) return; // Evita abrir el lightbox si la URL no es válida o es insegura

  lbImg.src = safeUrl;
  lbImg.alt = link.querySelector("img")?.alt || "";
  lbCaption.textContent = link.getAttribute("data-caption") || "";
  lightbox.classList.add("is-open");
  closeBtn.focus();
  document.body.style.overflow = "hidden";
}

function closeLightbox() {
  lightbox.classList.remove("is-open");
  lbImg.src = "";
  document.body.style.overflow = "";
}

    galleryLinks.forEach(function (link) {
      link.addEventListener("click", function (e) {
        e.preventDefault();
        openLightbox(link);
      });
    });
    closeBtn.addEventListener("click", closeLightbox);
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && lightbox.classList.contains("is-open")) closeLightbox();
    });
  }

  /* ===== Reservas con cancelación por enlace (aforo máx. 16 por clase, compartido entre dispositivos) ===== */
  var bookingGrid = document.querySelector("#reserva-grid");
  var bookingForm = document.querySelector("#reserva-form");
  var cancelForm = document.querySelector("#cancelar-form");

  var CAPACITY = 16;
  var MAX_NAME = 40;
  var MAX_EMAIL = 100;
  var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; /* 32 símbolos, sin 0/O/1/I */
  var CODE_LENGTH = 12;

  var firebaseConfig = {
    apiKey: "AIzaSyC9bXWofN3gCQ8ITrInnc-lQ5g53d3TiAw",
    authDomain: "aurea-fitness.firebaseapp.com",
    databaseURL: "https://aurea-fitness-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "aurea-fitness"
  };

  /* Envío del correo con un Google Apps Script propio: pega aquí la URL de tu aplicación web (termina en /exec) */
  var MAIL_ENDPOINT = "https://script.google.com/macros/s/AKfycbyfJjlvWYbcM0vPA8WLPV8bl8nnV7aMBAlVYngMI5Vrmw45a7KH8tWnnKmcefOCkEoM/exec";

  var CLASSES = [];
  var db = null;

  function connectFirebase(showError) {
    if (typeof firebase === "undefined") {
      showError("No se pudo cargar el sistema de reservas. Inténtalo más tarde.");
      return false;
    }
    if (/PEGA_AQUI/.test(firebaseConfig.databaseURL)) {
      showError("El sistema de reservas aún no está configurado.");
      return false;
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(firebaseConfig);
    }
    db = firebase.database();
    return true;
  }

  /* Las clases se leen de la tabla de horarios.html: es el único sitio donde se editan */
  function slug(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().slice(0, 3);
  }

  function loadClasses() {
    return fetch("horarios.html", { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var table = doc.querySelector(".timetable");
        if (!table) throw new Error("sin tabla");
        var days = Array.prototype.map.call(table.querySelectorAll("thead th"), function (th) {
          return th.textContent.trim();
        }).slice(1);
        var list = [];
        days.forEach(function (day, col) {
          table.querySelectorAll("tbody tr").forEach(function (row) {
            var time = row.querySelector("th").textContent.trim();
            var cell = row.querySelectorAll("td")[col];
            var b = cell && cell.querySelector("b");
            if (!b) return; /* celda vacía */
            var info = (cell.querySelector("span") || {}).textContent || "";
            var parts = info.split("·");
            list.push({
              id: slug(day) + "-" + time.replace(":", ""),
              day: day,
              time: time,
              name: b.textContent.trim(),
              duration: parseInt(parts[0], 10) || "",
              trainer: (parts[1] || "").trim()
            });
          });
        });
        if (!list.length) throw new Error("sin clases");
        CLASSES = list;
      });
  }

  /* Fecha del sábado más reciente: las plazas se reinician cada sábado a las 00:00 */
  function weekKey() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  var DAY_INDEX = {
    "domingo": 0, "dom": 0,
    "lunes": 1, "lun": 1,
    "martes": 2, "mar": 2,
    "miercoles": 3, "miércoles": 3, "mie": 3, "mié": 3,
    "jueves": 4, "jue": 4,
    "viernes": 5, "vie": 5,
    "sabado": 6, "sábado": 6, "sab": 6, "sáb": 6
  };

  function classStartDate(cls) {
    var rawDay = (cls.day || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    var targetDay = DAY_INDEX[rawDay];
    if (typeof targetDay !== "number") return null;

    var timeMatch = (cls.time || "").match(/(\d{1,2})\s*:\s*(\d{2})/);
    if (!timeMatch) return null;
    var hours = parseInt(timeMatch[1], 10);
    var minutes = parseInt(timeMatch[2], 10);
    if (isNaN(hours) || isNaN(minutes)) return null;

    /* Ciclo semanal de sábado (6) a viernes (5), igual que weekKey() */
    var now = new Date();
    var sat = new Date(now);
    sat.setHours(0, 0, 0, 0);
    sat.setDate(sat.getDate() - ((sat.getDay() + 1) % 7));

    var offsetFromSat = (targetDay + 1) % 7;
    var dt = new Date(sat);
    dt.setDate(sat.getDate() + offsetFromSat);
    dt.setHours(hours, minutes, 0, 0);
    return dt;
  }

  function isClassPast(cls) {
    var start = classStartDate(cls);
    if (!start) return false;
    return start.getTime() <= Date.now();
  }

  function normalizeBooking(item, idx) {
    if (!item || typeof item.nombre !== "string") return null;
    var cleanName = item.nombre.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
    if (!cleanName) return null;
    return {
      id: typeof item.id === "string" && item.id ? item.id : ("legacy-" + idx),
      nombre: cleanName
    };
  }

  /* Normaliza lo que llega de la base de datos: solo entradas válidas con nombre */
  function toList(v) {
    if (!v) return [];
    var raw = Array.isArray(v) ? v : Object.keys(v).map(function (k) { return v[k]; });
    var out = [];
    raw.forEach(function (item, idx) {
      var norm = normalizeBooking(item, idx);
      if (norm) out.push(norm);
    });
    return out;
  }


  /* Código secreto de cancelación: solo viaja en el enlace del correo.
     En la base de datos pública se guarda únicamente su huella (SHA-256), no el código. */
  function newCode() {
    var bytes = new Uint8Array(CODE_LENGTH);
    window.crypto.getRandomValues(bytes);
    var out = "";
    for (var i = 0; i < CODE_LENGTH; i++) {
      out += CODE_ALPHABET.charAt(bytes[i] % CODE_ALPHABET.length);
    }
    return out;
  }

  function prettyCode(code) {
    return code.replace(/(.{4})(?=.)/g, "$1-");
  }

  function sha256Id(text) {
    if (!window.crypto || !window.crypto.subtle) {
      return Promise.reject(new Error("sin-crypto"));
    }
    return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("").slice(0, 20);
    });
  }

  function cancelUrl(code) {
    var base = window.location.href.split(/[?#]/)[0];
    return base + "?c=" + code + "#cancelar-form";
  }

  function emailConfigured() {
    return !/PEGA_AQUI/.test(MAIL_ENDPOINT);
  }

  function sendCancelEmail(data) {
    /* Sin cabeceras: es una petición "simple", no necesita permisos CORS previos */
    return fetch(MAIL_ENDPOINT, { method: "POST", body: JSON.stringify(data) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error("email");
      });
  }

  /* Códigos guardados en este dispositivo: así la persona no depende solo de apuntarlo */
  var STORAGE_KEY = "aurea-codigos-reserva";
  function readSaved() {
    try {
      var v = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (c) { return typeof c === "string" && c.length === CODE_LENGTH; }) : [];
    } catch (err) {
      return [];
    }
  }
  function writeSaved(list) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-20))); } catch (err) {}
  }
  function saveCode(code) {
    writeSaved(readSaved().concat(code));
  }
  function removeCode(code) {
    writeSaved(readSaved().filter(function (c) { return c !== code; }));
  }

  function initBookings() {
    var select = bookingForm.querySelector("#class-select");
    var emailInput = bookingForm.querySelector("#r-email");
    var formStatus = bookingForm.querySelector(".form-status");
    var cancelInput = cancelForm ? cancelForm.querySelector("#cancel-code") : null;

    if (!connectFirebase(function (m) { bookingGrid.textContent = m; })) return;

    var currentData = {};
    var weekRef = null;
    var shownWeek = null;

    function listen() {
      var key = weekKey();
      if (key === shownWeek) return;
      if (weekRef) weekRef.off();
      shownWeek = key;
      currentData = {};
      weekRef = db.ref("reservas/" + key);
      weekRef.on("value", function (snapshot) {
        currentData = snapshot.val() || {};
        draw();
      }, function () {
        bookingGrid.textContent = "No se pudo cargar la disponibilidad. Comprueba tu conexión.";
      });
    }

    function draw() {
      bookingGrid.innerHTML = "";
      CLASSES.forEach(function (cls) {
        var reservas = toList(currentData[cls.id]);
        var left = Math.max(0, CAPACITY - reservas.length);
        var full = left === 0;
        var past = isClassPast(cls);
        var unavailable = full || past;

        var card = document.createElement("article");
        card.className = "service" + (full ? " is-full" : "") + (past ? " is-past" : "");
        card.style.borderTopColor = unavailable ? "var(--patina-400)" : "var(--gold-500)";
        if (past) card.style.opacity = "0.72";

        var badge;
        if (past) {
          badge = '<span style="color:var(--patina-400); font-weight:700;">Clase iniciada / pasada</span>';
        } else if (full) {
          badge = '<span style="color:var(--patina-400); font-weight:700;">Completo</span>';
        } else {
          badge = '<span style="color:var(--gold-300); font-weight:700;">' + left + ' / ' + CAPACITY + ' plazas libres</span>';
        }

        var btnLabel = past ? "No disponible" : (full ? "Completo" : "Elegir esta clase");
        var btnClass = unavailable ? "btn--outline" : "btn--primary";

        /* Solo datos fijos de CLASSES van en innerHTML */
        card.innerHTML =
          '<p style="font-family:var(--font-display); font-size:1.1rem; margin-bottom:.1em; color:var(--gold-500);">' + cls.day + ' · ' + cls.time + '</p>' +
          '<h3 style="margin-bottom:.15em;">' + cls.name + '</h3>' +
          '<p style="color:var(--patina-300); margin-bottom:.6em;">' + (cls.duration ? cls.duration + ' min · ' : '') + cls.trainer + '</p>' +
          '<p style="margin-bottom:1em;">' + badge + '</p>' +
          '<button type="button" class="btn ' + btnClass + ' btn--block" data-pick="' + cls.id + '"' + (unavailable ? ' disabled' : '') + '>' +
          btnLabel +
          '</button>';

        /* Lista de reservas; nombres añadidos siempre como texto */
        if (reservas.length) {
          var ul = document.createElement("ul");
          ul.style.cssText = "list-style:none; padding:.7em 0 0; margin:1em 0 0; border-top:1px solid var(--teal-600); font-size:.86rem; color:var(--patina-300);";

          reservas.forEach(function (item) {
            var li = document.createElement("li");
            li.style.cssText = "padding:4px 0;";
            li.textContent = "• " + item.nombre;
            ul.appendChild(li);
          });

          card.appendChild(ul);
        }

        bookingGrid.appendChild(card);
      });

      /* Repoblar el desplegable del formulario de reserva */
      var currentValue = select.value;
      select.innerHTML = '<option value="">Selecciona una clase…</option>';
      CLASSES.forEach(function (cls) {
        var left = Math.max(0, CAPACITY - toList(currentData[cls.id]).length);
        var past = isClassPast(cls);
        var opt = document.createElement("option");
        opt.value = cls.id;
        if (past) {
          opt.textContent = cls.day + " " + cls.time + " — " + cls.name + " (Ya iniciada)";
          opt.disabled = true;
        } else if (left === 0) {
          opt.textContent = cls.day + " " + cls.time + " — " + cls.name + " (Completo)";
          opt.disabled = true;
        } else {
          opt.textContent = cls.day + " " + cls.time + " — " + cls.name + " (" + left + " libres)";
        }
        select.appendChild(opt);
      });
      if (currentValue) {
        var prevOpt = select.querySelector('option[value="' + currentValue + '"]');
        if (prevOpt && !prevOpt.disabled) select.value = currentValue;
        else select.value = "";
      }

      bookingGrid.querySelectorAll("[data-pick]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var pickedCls = CLASSES.find(function (c) { return c.id === btn.getAttribute("data-pick"); });
          if (!pickedCls || isClassPast(pickedCls)) return;
          select.value = pickedCls.id;
          bookingForm.scrollIntoView({ behavior: "smooth", block: "start" });
          select.focus();
        });
      });

      prefillSavedCode();
    }

    function prefillSavedCode() {
      if (!cancelInput || cancelInput.value) return;
      var saved = readSaved();
      if (!saved.length) return;
      Promise.all(saved.map(function (code) {
        return sha256Id(code).then(function (h) { return { code: code, h: h }; });
      })).then(function (items) {
        if (cancelInput.value) return;
        var alive = items.filter(function (it) {
          return CLASSES.some(function (cls) {
            return !isClassPast(cls) && toList(currentData[cls.id]).some(function (b) { return b.id === it.h; });
          });
        });
        if (alive.length) cancelInput.value = prettyCode(alive[alive.length - 1].code);
      }).catch(function () {});
    }

    function showBookingResult(cls, link, email, code, emailSent) {
      formStatus.className = "form-status is-success";
      formStatus.textContent = "¡Reserva realizada! " + cls.name + ", " + cls.day + " a las " + cls.time + ". " +
        (emailSent
          ? "Te hemos enviado un correo a " + email + " con el enlace para cancelar. "
          : "No hemos podido enviarte el correo. ") +
        "Tu código de cancelación: " + prettyCode(code) + " · ";
      var a = document.createElement("a");
      a.href = link;
      a.textContent = "enlace para cancelar";
      formStatus.appendChild(a);
      if (!emailSent) {
        var body = "Tu reserva en ΛUREΛ FITNESS: " + cls.name + ", " + cls.day + " a las " + cls.time + ".\r\n\r\n" +
          "Código de cancelación: " + prettyCode(code) + "\r\n" +
          "Cancelar: " + link;
        var m = document.createElement("a");
        m.href = "mailto:" + encodeURIComponent(email) + "?subject=" + encodeURIComponent("Mi reserva: " + cls.name) + "&body=" + encodeURIComponent(body);
        m.textContent = "enviármelo por correo";
        formStatus.appendChild(document.createTextNode(" · "));
        formStatus.appendChild(m);
      }
    }

    bookingForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var nameInput = bookingForm.querySelector("#r-name");
      var nombre = nameInput.value.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
      var email = emailInput ? emailInput.value.trim().slice(0, MAX_EMAIL) : "";

      if (!nombre) {
        formStatus.textContent = "Escribe tu nombre para poder reservar.";
        formStatus.className = "form-status is-error";
        nameInput.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        formStatus.textContent = "Escribe un email válido: te enviaremos el código y el enlace para cancelar la reserva.";
        formStatus.className = "form-status is-error";
        if (emailInput) emailInput.focus();
        return;
      }
      var cls = CLASSES.find(function (c) { return c.id === select.value; });
      if (!cls) {
        formStatus.textContent = "Elige una clase de la lista.";
        formStatus.className = "form-status is-error";
        return;
      }
      if (isClassPast(cls)) {
        formStatus.textContent = "No puedes reservar una clase que ya ha empezado o de un día anterior.";
        formStatus.className = "form-status is-error";
        return;
      }

      var submitBtn = bookingForm.querySelector("button[type=submit]");
      submitBtn.disabled = true;
      formStatus.textContent = "Enviando…";
      formStatus.className = "form-status is-success";

      var code = newCode();
      var bookedWeek = shownWeek;

      sha256Id(code).then(function (id) {
        return new Promise(function (resolve) {
          weekRef.child(cls.id).transaction(function (lista) {
            if (isClassPast(cls)) return; // aborta si la clase ya empezó
            var arr = toList(lista).map(function (b) {
              return { id: b.id, nombre: b.nombre.slice(0, MAX_NAME) };
            });
            if (arr.length >= CAPACITY) return; // aborta: la clase se completó justo antes
            arr.push({ id: id, nombre: nombre });
            return arr;
          }, function (error, committed) {
            resolve({ error: error, committed: committed, id: id });
          });
        });
      }).then(function (res) {
        submitBtn.disabled = false;
        if (res.error) {
          formStatus.textContent = "No se pudo enviar la reserva. Comprueba tu conexión.";
          formStatus.className = "form-status is-error";
          return;
        }
        if (!res.committed) {
          formStatus.textContent = isClassPast(cls)
            ? "Esa clase ya ha empezado o ha pasado."
            : "Justo se ha completado esa clase. Elige otro horario.";
          formStatus.className = "form-status is-error";
          return;
        }

        /* El contacto se guarda en una zona de la base de datos que solo se puede escribir, no leer desde la web */
        db.ref("contactos/" + bookedWeek + "/" + res.id).set({
          nombre: nombre,
          email: email,
          clase: cls.id,
          creado: firebase.database.ServerValue.TIMESTAMP
        }).catch(function () {});

        var link = cancelUrl(code);
        saveCode(code);
        bookingForm.reset();
        prefillSavedCode();

        if (!emailConfigured()) {
          showBookingResult(cls, link, email, code, false);
          return;
        }
        sendCancelEmail({
          week: bookedWeek,
          classId: cls.id,
          code: code,
          email: email,
          nombre: nombre,
          clase: cls.name + ", " + cls.day + " a las " + cls.time
        }).then(function () {
          showBookingResult(cls, link, email, code, true);
        }).catch(function () {
          showBookingResult(cls, link, email, code, false);
        });
      }).catch(function () {
        submitBtn.disabled = false;
        formStatus.textContent = "Tu navegador no permite hacer reservas seguras. Usa la web con https:// o un navegador actualizado.";
        formStatus.className = "form-status is-error";
      });
    });

    /* Cancelación: el código llega por correo (o se abre el enlace reservar.html?c=CÓDIGO) */
    if (cancelForm) {
      var cancelStatus = cancelForm.querySelector(".form-status");

      var setCancelFeedback = function (message, isError) {
        if (!cancelStatus) return;
        cancelStatus.textContent = message;
        cancelStatus.className = "form-status " + (isError ? "is-error" : "is-success");
      };

      var urlCode = (new URLSearchParams(window.location.search).get("c") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (urlCode.length === CODE_LENGTH && cancelInput) cancelInput.value = prettyCode(urlCode);

      cancelForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var code = (cancelInput ? cancelInput.value : "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (code.length !== CODE_LENGTH) {
          setCancelFeedback("Escribe el código de 12 caracteres que te enviamos por correo.", true);
          return;
        }
        if (!weekRef) {
          setCancelFeedback("Estamos cargando las reservas. Inténtalo de nuevo en unos segundos.", true);
          return;
        }

        sha256Id(code).then(function (hashId) {
          var found = null;
          CLASSES.forEach(function (cls) {
            toList(currentData[cls.id]).forEach(function (b) {
              if (b.id === hashId) found = { cls: cls, booking: b };
            });
          });
          if (!found) {
            setCancelFeedback("No encontramos ninguna reserva con ese código. Puede que ya esté cancelada.", true);
            return;
          }
          var cls = found.cls;
          if (isClassPast(cls)) {
            setCancelFeedback("Esa reserva ya no se puede cancelar: la clase ya ha empezado o ha pasado.", true);
            return;
          }
          if (!window.confirm("¿Cancelar la reserva de " + found.booking.nombre + " en " + cls.name + " (" + cls.day + " " + cls.time + ")?")) return;

          setCancelFeedback("Cancelando reserva…", false);
          var cancelWeek = shownWeek;
          var removed = false;
          weekRef.child(cls.id).transaction(function (lista) {
            removed = false;
            if (lista === null) return lista; // aún sin datos locales: el servidor reintentará con los reales
            if (isClassPast(cls)) return;
            var arr = toList(lista);
            var next = arr.filter(function (b) { return b.id !== hashId; });
            if (next.length === arr.length) return; // la reserva ya no está
            removed = true;
            return next.length ? next.map(function (b) { return { id: b.id, nombre: b.nombre }; }) : null;
          }, function (error, committed) {
            if (error) {
              setCancelFeedback("No se pudo cancelar la reserva. Comprueba tu conexión.", true);
            } else if (committed && removed) {
              db.ref("contactos/" + cancelWeek + "/" + hashId).remove().catch(function () {});
              removeCode(code);
              setCancelFeedback("Reserva cancelada: " + cls.name + ", " + cls.day + " a las " + cls.time + ". La plaza vuelve a estar libre.", false);
              cancelForm.reset();
            } else {
              setCancelFeedback("No se pudo cancelar: la reserva ya no existe o la clase ya ha empezado.", true);
            }
          });
        }).catch(function () {
          setCancelFeedback("Tu navegador no permite comprobar el código. Usa la web con https:// o un navegador actualizado.", true);
        });
      });
    }

    bookingGrid.textContent = "Cargando clases…";
    loadClasses().then(function () {
      listen();
      /* Si la página queda abierta al cambiar de semana o pasa la hora de clase, refresca */
      setInterval(function () {
        listen();
        draw();
      }, 60000);
    }).catch(function () {
      bookingGrid.textContent = "No se pudo cargar el horario de clases. Si abres la web desde un archivo local, usa un servidor (por ejemplo Live Server) o la web publicada.";
    });
  }

  if (bookingGrid && bookingForm) initBookings();

  /* Validación y envío del formulario de contacto */
  var form = document.querySelector("#contact-form");
  if (form) {
    var status = form.querySelector(".form-status");

    function setError(field, message) {
      var wrap = field.closest(".field");
      if (!wrap) return;
      wrap.classList.add("has-error");
      var out = wrap.querySelector(".field-error");
      if (out) out.textContent = message;
    }
    function clearError(field) {
      var wrap = field.closest(".field");
      if (wrap) wrap.classList.remove("has-error");
    }

    function validate() {
      var valid = true;
      var name = form.querySelector("#name");
      var email = form.querySelector("#email");
      var interest = form.querySelector("#interest");
      var message = form.querySelector("#message");
      var consent = form.querySelector("#consent");

      [name, email, interest, message].forEach(clearError);

      if (!name.value.trim()) { setError(name, "Indica tu nombre."); valid = false; }

      var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email.value.trim() || !emailPattern.test(email.value.trim())) {
        setError(email, "Introduce un email válido.");
        valid = false;
      }

      if (!interest.value) {
        setError(interest, "Selecciona una opción.");
        valid = false;
      }

      if (!message.value.trim() || message.value.trim().length < 10) {
        setError(message, "Cuéntanos brevemente qué necesitas (mínimo 10 caracteres).");
        valid = false;
      }

      if (consent && !consent.checked) {
        valid = false;
        status.textContent = "Debes aceptar la política de privacidad para continuar.";
        status.className = "form-status is-error";
      }

      return valid;
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      status.textContent = "";
      status.className = "form-status";

      /* Campo trampa anti-spam: los humanos no lo ven; si viene relleno, es un bot */
      var trap = form.querySelector('input[name="_gotcha"]');
      if (trap && trap.value) {
        status.textContent = "¡Gracias! Hemos recibido tu mensaje.";
        status.className = "form-status is-success";
        form.reset();
        return;
      }

      if (!validate()) {
        if (!status.textContent) {
          status.textContent = "Revisa los campos marcados en rojo.";
        }
        status.className = "form-status is-error";
        return;
      }

      if (/TU_ID/.test(form.action)) {
        status.textContent = "El formulario aún no está configurado.";
        status.className = "form-status is-error";
        return;
      }

      var submitBtn = form.querySelector("button[type=submit]");
      submitBtn.disabled = true;
      status.textContent = "Enviando…";
      status.className = "form-status is-success";

      fetch(form.action, {
        method: "POST",
        body: new FormData(form),
        headers: { "Accept": "application/json" }
      })
        .then(function (response) {
          if (response.ok) {
            status.textContent = "¡Gracias! Hemos recibido tu mensaje y te contactaremos en menos de 24 h.";
            status.className = "form-status is-success";
            form.reset();
          } else {
            status.textContent = "No se pudo enviar el mensaje. Inténtalo de nuevo o escríbenos a hola@gymcalera.es.";
            status.className = "form-status is-error";
          }
        })
        .catch(function () {
          status.textContent = "No se pudo enviar el mensaje. Comprueba tu conexión e inténtalo de nuevo.";
          status.className = "form-status is-error";
        })
        .finally(function () {
          submitBtn.disabled = false;
        });
    });
  }
})();
