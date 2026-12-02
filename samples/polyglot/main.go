package main

import (
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"example.com/polyglot/internal/handlers"
	"example.com/polyglot/internal/store"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	readTimeout := 5 * time.Second
	if v, err := time.ParseDuration(os.Getenv("READ_TIMEOUT")); err == nil {
		readTimeout = v
	}

	items := store.NewMemory()

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Get("/health", handlers.Health)
	r.Mount("/items", handlers.NewItems(items).Routes())

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           r,
		ReadHeaderTimeout: readTimeout,
	}
	log.Printf("listening on :%s", port)
	log.Fatal(srv.ListenAndServe())
}
