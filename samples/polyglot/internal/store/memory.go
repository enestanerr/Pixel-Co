package store

import "sync"

// Item is one stock entry.
type Item struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Quantity int    `json:"quantity"`
}

// Memory keeps items in memory; it is safe for concurrent use.
type Memory struct {
	mu    sync.Mutex
	next  int
	items map[int]Item
}

func NewMemory() *Memory {
	return &Memory{next: 1, items: make(map[int]Item)}
}

func (m *Memory) Add(in Item) Item {
	m.mu.Lock()
	defer m.mu.Unlock()
	in.ID = m.next
	m.next++
	m.items[in.ID] = in
	return in
}

func (m *Memory) Get(id int) (Item, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	item, ok := m.items[id]
	return item, ok
}

func (m *Memory) List() []Item {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]Item, 0, len(m.items))
	for id := 1; id < m.next; id++ {
		if item, ok := m.items[id]; ok {
			out = append(out, item)
		}
	}
	return out
}
