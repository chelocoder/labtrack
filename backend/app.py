
from flask import Flask, jsonify, request
from backend.models import practicas

MAX_TITULO = 120
MAX_CURSO = 80

app = Flask(
    __name__,
    static_folder="../frontend",
    static_url_path=""
)


@app.get("/api/salud")
def verificar_salud():
    """Comprueba que el servicio está disponible."""
    return jsonify({
        "aplicacion": "LabTrack",
        "estado": "operativo",
        "version": "0.1.0"
    })

@app.get("/")
def pagina_principal():
    """Muestra la interfaz web de SENATI LabTrack."""
    return app.send_static_file("index.html")

@app.get("/api/practicas")
def consultar_practicas():
    """Devuelve las prácticas filtradas o sus cantidades por estado."""
    if any(len(request.args.getlist(campo)) > 1 for campo in ("curso", "estado")):
        return jsonify({"error": "Los filtros curso y estado no admiten valores repetidos"}), 400

    curso = request.args.get("curso")
    estado = request.args.get("estado")
    if curso is not None:
        curso = curso.strip().casefold()
        if not curso:
            return jsonify({"error": "El filtro curso no puede estar vacío"}), 400

    if estado is not None:
        estado = estado.strip().casefold()
        if estado not in ("pendiente", "completada"):
            return jsonify({"error": "El estado debe ser pendiente o completada"}), 400

    resultado = filter_practices(practicas, curso, estado)
    valores = request.args.getlist("resumen")
    if len(valores) > 1 or (valores and valores[0] not in ("true", "false")):
        return jsonify({"error": "El parámetro resumen debe ser true o false"}), 400

    return responder_consulta(resultado, include_summary=valores == ["true"])


def filter_practices(records, course, status):
    """Selecciona prácticas en su orden original con filtros ya normalizados."""
    return [
        record for record in records
        if (course is None or record["curso"].casefold() == course)
        and (status is None or record["completada"] == (status == "completada"))
    ]


def responder_consulta(records, include_summary):
    if not include_summary:
        return jsonify(records), 200

    return jsonify(summarize_practices(records)), 200


def summarize_practices(records):
    """Calcula las cantidades por estado de los registros seleccionados."""
    completed = sum(record["completada"] for record in records)
    total = len(records)
    return {"total": total, "pendientes": total - completed, "completadas": completed}

def normalize_required_text(data, fields):
    """Normaliza los campos obligatorios antes de comprobar sus límites."""
    normalized = {}
    for key, label, _ in fields:
        value = data.get(key)
        text = value.strip() if isinstance(value, str) else ""
        if not text:
            return None, f"{label} es obligatorio"
        normalized[key] = text

    for key, label, max_length in fields:
        if len(normalized[key]) > max_length:
            return None, f"{label} admite como máximo {max_length} caracteres"

    return normalized, None


@app.post("/api/practicas")
def registrar_practica():
    """Registra una nueva práctica de aprendizaje."""
    datos = request.get_json(silent=True)

    if not isinstance(datos, dict):
        return jsonify({"error": "Se requiere un objeto JSON válido"}), 400

    fields, error = normalize_required_text(datos, (
        ("titulo", "El título", MAX_TITULO),
        ("curso", "El curso", MAX_CURSO),
    ))
    if error is not None:
        return jsonify({"error": error}), 400

    nuevo_id = max((p["id"] for p in practicas), default=0) + 1

    nueva_practica = {
        "id": nuevo_id,
        "titulo": fields["titulo"],
        "curso": fields["curso"],
        "completada": False
    }

    practicas.append(nueva_practica)

    return jsonify(nueva_practica), 201

@app.patch("/api/practicas/<int:practica_id>")
def completar_practica(practica_id):
    """Marca una práctica de aprendizaje como completada."""

    practica = next(
        (p for p in practicas if p["id"] == practica_id),
        None
    )

    if practica is None:
        return jsonify({
            "error": "La práctica solicitada no existe"
        }), 404

    practica["completada"] = True

    return jsonify(practica), 200


if __name__ == "__main__":
    app.run(debug=True)
