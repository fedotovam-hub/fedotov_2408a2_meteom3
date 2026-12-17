import pickle
import random
import sqlite3
from datetime import datetime
from pathlib import Path

import numpy as np
from flask import Flask, jsonify, render_template, request
from sklearn.metrics import silhouette_score

from climate import climate_bp
from data_gen import generate_batch, random_batch_size

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "meteo.db"
MODEL_PATH = BASE_DIR / "model.pkl"

app = Flask(__name__)
app.register_blueprint(climate_bp, url_prefix="/api")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def add_new_batch(n=None):
    """Генерация и запись в таблицу history новых показаний метеостанции.
    Студент может вызвать её из /api/train, чтобы сымитировать работу станции.
    Возвращает список добавленных строк (Temperature, Humidity).
    """
    if n is None:
        n = random_batch_size()
    rows = generate_batch(n)
    conn = get_db()
    cur = conn.cursor()
    cur.executemany(
        "INSERT INTO history (Temperature, Humidity) VALUES (?, ?)", rows
    )
    conn.commit()
    conn.close()
    return rows


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/logs", methods=["GET"])
def get_logs():
    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT id, timestamp, model_version, status, inertia, silhouette
        FROM training_logs
        ORDER BY id DESC
        LIMIT 20
        """
    )
    rows = [dict(row) for row in cur.fetchall()]
    conn.close()
    return jsonify(rows)


@app.route("/api/train", methods=["POST"])
def train_model():
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    next_version = 1

    try:
        with open(MODEL_PATH, "rb") as f:
            payload = pickle.load(f)

        model = payload["model"]
        current_version = int(payload.get("version", 1))
        next_version = current_version + 1

        add_new_batch()

        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT Temperature, Humidity FROM history")
        data_rows = cur.fetchall()
        conn.close()

        if len(data_rows) < model.n_clusters:
            raise ValueError("Недостаточно данных в history для дообучения")

        X = np.array([(r["Temperature"], r["Humidity"]) for r in data_rows], dtype=float)

        model.partial_fit(X)

        labels = model.predict(X)
        inertia_val = round(float(model.inertia_), 4)
        silhouette_val = round(float(silhouette_score(X, labels)), 4)

        new_payload = {"model": model, "version": next_version}
        with open(MODEL_PATH, "wb") as f:
            pickle.dump(new_payload, f)

        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO training_logs (timestamp, model_version, status, inertia, silhouette)
            VALUES (?, ?, ?, ?, ?)
            """,
            (timestamp, str(next_version), "success", inertia_val, silhouette_val),
        )
        conn.commit()
        conn.close()

        return jsonify({
            "status": "success",
            "message": f"Модель успешно дообучена до версии {next_version}",
            "version": next_version,
            "inertia": inertia_val,
            "silhouette": silhouette_val,
        })

    except Exception as e:
        try:
            conn = get_db()
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO training_logs (timestamp, model_version, status, inertia, silhouette)
                VALUES (?, ?, ?, ?, ?)
                """,
                (timestamp, str(next_version), f"error: {e}", None, None),
            )
            conn.commit()
            conn.close()
        except Exception:
            pass

        return jsonify({"status": "error", "message": str(e)}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
