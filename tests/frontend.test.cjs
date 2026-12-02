const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "../frontend/js/app.js"), "utf8");
const pending = { id: 7, titulo: "Torno", curso: "Mecánica", completada: false };
const completed = { id: 2, titulo: "Circuito", curso: "Electrónica", completada: true };

class Element {
    constructor(tag) {
        this.tag = tag;
        this.children = [];
        this.events = new Map();
        this.style = {};
        this.value = "";
        this.textContent = "";
        this.resetCount = 0;
    }

    set textContent(text) {
        this.text = text;
        this.children = [];
    }

    get textContent() {
        return this.text + this.children.map(child => child.textContent).join("");
    }

    replaceChildren(...children) {
        this.text = "";
        this.children = children;
    }

    append(...children) {
        this.children.push(...children);
    }

    appendChild(child) {
        this.append(child);
    }

    addEventListener(type, listener) {
        this.events.set(type, listener);
    }

    reset() {
        this.resetCount++;
    }
}

function json(status, data) {
    return Response.json(data, { status });
}

async function loadPage(t, ...responses) {
    const form = new Element("form");
    const list = new Element("div");
    const message = new Element("p");
    const title = new Element("input");
    const course = new Element("input");
    const elements = new Map([
        ["form-practica", form], ["lista-practicas", list], ["mensaje", message],
        ["titulo", title], ["curso", course],
    ]);
    const requests = [];
    const document = {
        getElementById: id => elements.get(id),
        createElement: tag => new Element(tag),
    };

    t.after(() => assert.equal(requests.length, responses.length));
    await runInNewContext(source, {
        document,
        async fetch(url, options = {}) {
            const reply = responses[requests.length];
            requests.push({ url, method: options.method ?? "GET", body: options.body });
            if (reply instanceof Error) {
                throw reply;
            }
            return reply;
        },
    }, { filename: "frontend/js/app.js" });

    async function submit() {
        let prevented = false;
        await form.events.get("submit")({ preventDefault() { prevented = true; } });
        assert.equal(prevented, true);
    }

    return { form, list, message, title, course, requests, submit };
}

function describeCard(card) {
    const [description, button] = card.children;
    return {
        tag: card.tag,
        className: card.className,
        description: description.children.map(child => [child.tag, child.textContent]),
        button: button ? [button.tag, button.textContent] : undefined,
    };
}

test("carga tarjetas en el orden recibido y muestra textos, estados y botón", async t => {
    const page = await loadPage(t, json(200, [pending, completed]));
    assert.deepEqual(page.requests, [{ url: "/api/practicas", method: "GET", body: undefined }]);
    assert.deepEqual(page.list.children.map(describeCard), [
        { tag: "article", className: "practica",
            description: [["h3", "Torno"], ["p", "Curso: Mecánica"], ["span", "Pendiente"]],
            button: ["button", "Completar"] },
        { tag: "article", className: "practica",
            description: [["h3", "Circuito"], ["p", "Curso: Electrónica"], ["span", "Completada"]],
            button: undefined },
    ]);
});

test("el clic envía PATCH al ID correcto y recarga la tarjeta como completada", async t => {
    const done = { ...pending, completada: true };
    const page = await loadPage(t, json(200, [pending]), json(200, done), json(200, [done]));
    await page.list.children[0].children[1].events.get("click")();
    assert.deepEqual(page.requests.map(({ url, method }) => [url, method]), [
        ["/api/practicas", "GET"], ["/api/practicas/7", "PATCH"], ["/api/practicas", "GET"],
    ]);
    assert.equal(page.list.children.length, 1);
    const card = describeCard(page.list.children[0]);
    assert.deepEqual(card.description[2], ["span", "Completada"]);
    assert.equal(card.button, undefined);
    assert.equal(page.message.textContent, "Práctica completada correctamente.");
});

test("muestra el estado de una lista vacía", async t => {
    const page = await loadPage(t, json(200, []));
    assert.equal(page.list.children.length, 0);
    assert.equal(page.list.textContent, "Todavía no hay prácticas registradas.");
});

for (const [label, response] of [
    ["error HTTP", json(500, { error: "detalle interno" })],
    ["error de red", new Error("sin conexión")],
]) {
    test("consulta con " + label + " muestra un error genérico y ninguna tarjeta", async t => {
        const page = await loadPage(t, response);
        assert.equal(page.list.children.length, 0);
        assert.equal(page.list.textContent, "Error al cargar las prácticas.");
        assert.equal(page.message.textContent, "No se pudieron consultar las prácticas");
        assert.equal(page.message.style.color, "#b91c1c");
    });
}

test("envía el alta con campos recortados, limpia el formulario y recarga", async t => {
    const page = await loadPage(t, json(200, []), json(201, pending), json(200, [pending]));
    page.title.value = " Torno ";
    page.course.value = " Mecánica ";
    await page.submit();
    assert.deepEqual(page.requests[1], {
        url: "/api/practicas", method: "POST",
        body: JSON.stringify({ titulo: "Torno", curso: "Mecánica" }),
    });
    assert.equal(page.requests[2].method, "GET");
    assert.equal(page.form.resetCount, 1);
    assert.deepEqual(describeCard(page.list.children[0]).description[0], ["h3", "Torno"]);
    assert.equal(page.message.textContent, "Práctica registrada correctamente.");
});

for (const [status, data, message] of [
    [400, { error: " El título es obligatorio " }, "El título es obligatorio"],
    [500, { error: "detalle interno" }, "No se pudo registrar la práctica"],
]) {
    test("alta rechazada con HTTP " + status + " conserva formulario y lista", async t => {
        const page = await loadPage(t, json(200, [pending]), json(status, data));
        const card = page.list.children[0];
        await page.submit();
        assert.equal(page.requests[1].method, "POST");
        assert.equal(page.form.resetCount, 0);
        assert.equal(page.list.children[0], card);
        assert.equal(page.message.textContent, message);
        assert.equal(page.message.style.color, "#b91c1c");
    });
}

for (const [label, response, message] of [
    ["HTTP 404", json(404, { error: "La práctica solicitada no existe" }), "La práctica solicitada no existe"],
    ["error de red", new Error("sin conexión"), "No se pudo completar la práctica"],
]) {
    test("PATCH con " + label + " mantiene la tarjeta pendiente y el botón", async t => {
        const page = await loadPage(t, json(200, [pending]), response);
        const card = page.list.children[0];
        const button = card.children[1];
        await button.events.get("click")();
        assert.equal(page.requests[1].method, "PATCH");
        assert.equal(page.requests[1].url, "/api/practicas/7");
        assert.equal(page.list.children[0], card);
        assert.equal(card.children[1], button);
        assert.deepEqual(describeCard(card).description[2], ["span", "Pendiente"]);
        assert.equal(page.message.textContent, message);
        assert.equal(page.message.style.color, "#b91c1c");
    });
}
