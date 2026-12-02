import copy
import pytest

from backend.app import app
from backend.models import practicas


@pytest.fixture
def cliente():
    """Prepara un cliente HTTP y aísla los datos de cada prueba."""
    datos_originales = copy.deepcopy(practicas)

    app.config["TESTING"] = True

    with app.test_client() as cliente_prueba:
        yield cliente_prueba

    practicas[:] = datos_originales
