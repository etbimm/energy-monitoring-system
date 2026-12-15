import pytest

from app.acquisition import simulator


@pytest.fixture(autouse=True)
def fresh_simulator_counters():
    """Counter energi simulator tidak boleh terbawa antar tes."""
    simulator.reset_counters()
    yield
    simulator.reset_counters()
