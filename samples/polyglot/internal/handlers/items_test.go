package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.com/polyglot/internal/store"
)

func TestCreateThenList(t *testing.T) {
	srv := httptest.NewServer(NewItems(store.NewMemory()).Routes())
	defer srv.Close()

	res, err := http.Post(srv.URL+"/", "application/json", strings.NewReader(`{"name":"Lamp","quantity":2}`))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("create: status %d, want %d", res.StatusCode, http.StatusCreated)
	}

	res, err = http.Get(srv.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var items []store.Item
	if err := json.NewDecoder(res.Body).Decode(&items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Name != "Lamp" {
		t.Fatalf("list: got %+v", items)
	}
}
