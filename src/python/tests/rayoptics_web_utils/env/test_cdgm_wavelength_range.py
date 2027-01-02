"""Test that lens layouts can colour every glass the app offers.

WORKAROUND(opticalglass 2.0.3 CDGM wavelength-range bug): when
``test_upstream_rejects_cdgm_wavelength_labels`` fails after an opticalglass
upgrade, opticalglass has probably fixed the bug. Delete
``rayoptics_web_utils/env/cdgm_wavelength_range.py``, its call in ``env/env.py``
and that test, and keep the others.
"""

import pytest

VENDOR_CATALOGS = ("CDGM", "Hikari", "Hoya", "Ohara", "Schott", "Sumita")


def test_upstream_rejects_cdgm_wavelength_labels():
    """opticalglass cannot look up CDGM's numeric column labels.

    If this fails, remove the workaround (see the module docstring) instead of
    updating this test.
    """
    from opticalglass.glassfactory import create_glass
    from rayoptics_web_utils.env import cdgm_wavelength_range

    with pytest.raises(KeyError, match="2325.42"):
        cdgm_wavelength_range._upstream_get_wl_range(create_glass("H-K9L", "CDGM"))


def test_cdgm_wavelength_range_spans_the_tabulated_indices():
    from opticalglass.glassfactory import create_glass

    glass = create_glass("H-K9L", "CDGM")

    assert glass.get_wl_range() == (302.15, 2325.42)
    assert glass.within_wl_range("F")
    assert not glass.within_wl_range(200.0)


@pytest.mark.parametrize("catalog_name", VENDOR_CATALOGS)
def test_every_vendor_glass_has_a_layout_color(catalog_name):
    """RayOptics colours each element from its glass, so one failure blanks the layout."""
    from opticalglass.glassfactory import create_glass
    from rayoptics.gui.util import calc_render_color_for_material
    from rayoptics_web_utils.glass.glass import get_glass_catalog_data

    glass_names = list(get_glass_catalog_data(catalog_name))

    assert len(glass_names) > 100
    for name in glass_names:
        assert len(calc_render_color_for_material(create_glass(name, catalog_name))) == 4, name


def test_lens_layout_draws_a_cdgm_element(make_cooke_triplet):
    from rayoptics.seq.medium import decode_medium
    from rayoptics_web_utils.plotting import plot_lens_layout

    opm = make_cooke_triplet()
    opm["seq_model"].gaps[1].medium = decode_medium("H-LaK52", "CDGM")
    opm.update_model()

    assert plot_lens_layout(opm)
