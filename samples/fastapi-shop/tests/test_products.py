CAP = {"sku": "CAP-03", "name": "Cap", "price": "9.90", "stock": 5}


def test_catalogue_is_public(client):
    response = client.get("/products/")
    assert response.status_code == 200
    assert [p["sku"] for p in response.json()] == ["MUG-01", "TEE-02"]


def test_unknown_product_is_404(client):
    assert client.get("/products/99").status_code == 404


def test_adding_a_product_needs_sign_in(client):
    assert client.post("/products/", json=CAP).status_code == 401


def test_buyer_cannot_add_a_product(client, buyer_headers):
    assert client.post("/products/", json=CAP, headers=buyer_headers).status_code == 403


def test_admin_adds_a_product(client, admin_headers):
    response = client.post("/products/", json=CAP, headers=admin_headers)
    assert response.status_code == 201
    assert response.json()["sku"] == "CAP-03"
    assert len(client.get("/products/").json()) == 3
