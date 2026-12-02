from flask import Flask, abort, flash, redirect, render_template, request, session, url_for

import config
from auth import check_password, login_required
from db import close_db, execute, query_db
from filters import datetimeformat, excerpt
from mailer import send_contact_mail

app = Flask(__name__)
app.config.from_object(config)
app.teardown_appcontext(close_db)
app.add_template_filter(datetimeformat)
app.add_template_filter(excerpt)


@app.route("/")
def index():
    posts = query_db("SELECT * FROM posts ORDER BY created DESC LIMIT ?", [config.POSTS_PER_PAGE])
    return render_template("index.html", posts=posts)


@app.route("/post/<int:post_id>")
def show_post(post_id):
    post = query_db("SELECT * FROM posts WHERE id = ?", [post_id], one=True)
    if post is None:
        abort(404)
    return render_template("post.html", post=post)


@app.route("/new", methods=["GET", "POST"])
@login_required
def new_post():
    if request.method == "POST":
        execute("INSERT INTO posts (title, body, author_id) VALUES (?, ?, ?)",
                [request.form["title"], request.form["body"], session["user_id"]])
        flash("Post published.")
        return redirect(url_for("index"))
    return render_template("new.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    error = None
    if request.method == "POST":
        user = query_db("SELECT * FROM users WHERE username = ?", [request.form["username"]], one=True)
        if user is not None and check_password(user["password_hash"], request.form["password"]):
            session["user_id"] = user["id"]
            return redirect(url_for("index"))
        error = "Wrong username or password."
    return render_template("login.html", error=error)


@app.route("/logout")
def logout():
    session.pop("user_id", None)
    return redirect(url_for("index"))


@app.route("/contact", methods=["GET", "POST"])
def contact():
    if request.method == "POST":
        send_contact_mail(request.form["email"], request.form["message"])
        flash("Thanks, your message was sent.")
        return redirect(url_for("index"))
    return render_template("contact.html")


if __name__ == "__main__":
    app.run(debug=config.DEBUG)
