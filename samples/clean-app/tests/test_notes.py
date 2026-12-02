from app.routers import notes


def test_health_is_open(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_notes_need_sign_in(client):
    assert client.get("/notes/").status_code == 401


def test_note_body_is_validated(signed_in):
    assert signed_in.post("/notes/", json={"title": ""}).status_code == 422


def test_suggest_title(signed_in, monkeypatch):
    monkeypatch.setattr(notes, "suggest_title", lambda text: "Shopping list")
    reply = signed_in.post("/notes/suggest-title", json={"body": "milk, eggs, bread"})
    assert reply.json() == {"title": "Shopping list"}


def test_import_rejects_text_that_is_not_a_list(signed_in):
    assert signed_in.post("/import/", json={"text": "just a sentence"}).status_code == 400


def test_upload_rejects_unknown_types(signed_in):
    upload = {"file": ("page.html", b"<p>hi</p>", "text/html")}
    assert signed_in.post("/files/?note_id=1", files=upload).status_code == 415
