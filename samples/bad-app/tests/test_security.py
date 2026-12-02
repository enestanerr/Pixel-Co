from app.security import create_token, hash_password, read_token, verify_password


def test_password_round_trip():
    hashed = hash_password("SAHTE-parola")
    assert verify_password("SAHTE-parola", hashed)
    assert not verify_password("wrong", hashed)


def test_token_round_trip():
    issued = create_token("42")
    assert read_token(issued) == "42"
