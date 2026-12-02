package handlers

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/render"

	"example.com/polyglot/internal/store"
)

// Items serves the /items resource from a store.
type Items struct {
	store *store.Memory
}

// NewItems returns the handlers for s.
func NewItems(s *store.Memory) *Items {
	return &Items{store: s}
}

// Routes mounts the handlers on a router of their own.
func (h *Items) Routes() chi.Router {
	r := chi.NewRouter()
	r.Get("/", h.list)
	r.Post("/", h.create)
	r.Get("/{id}", h.get)
	return r
}

func (h *Items) list(w http.ResponseWriter, r *http.Request) {
	render.JSON(w, r, h.store.List())
}

func (h *Items) create(w http.ResponseWriter, r *http.Request) {
	var in store.Item
	if err := render.DecodeJSON(r.Body, &in); err != nil || in.Name == "" {
		render.Status(r, http.StatusBadRequest)
		render.JSON(w, r, map[string]string{"error": "name is required"})
		return
	}
	render.Status(r, http.StatusCreated)
	render.JSON(w, r, h.store.Add(in))
}

func (h *Items) get(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	item, ok := h.store.Get(id)
	if !ok {
		http.NotFound(w, r)
		return
	}
	render.JSON(w, r, item)
}
