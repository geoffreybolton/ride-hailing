/**
 * Tests for Nominatim-backed place helpers.
 *
 * Focuses on how raw API payloads are normalized into our internal Place shape.
 */
import { searchPlaces, reverseGeocode } from '../../mobile-shared/places/nominatim';

// Stub `global.fetch` for each test. Individual specs control the payload
beforeEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    global.fetch = jest.fn() as any;
});

afterEach(() => {
    jest.resetAllMocks();
});

it('searchPlaces maps API shape to Place[]', async () => {
    // Pretend Nominatim returned two matching places for the query
    (global.fetch as jest.Mock).mockResolvedValue({
        json: async () => ([
            {place_id: 123, display_name: '11, Main St, City', lat: '12.34', lon: '56.78'},
            {
                place_id: 456,
                display_name: 'Adventure Landing, 2740 Meridian Dr',
                lat: '1',
                lon: '2'
            },
        ]),
    });

    const out = await searchPlaces('Main', 2);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    // Expect normalized IDs, numeric coordinates, and a derived short name
    expect(out).toEqual([
        {id: '123', name: '11', lat: 12.34, lng: 56.78, display: '11, Main St, City'},
        {
            id: '456',
            name: 'Adventure Landing',
            lat: 1,
            lng: 2,
            display: 'Adventure Landing, 2740 Meridian Dr'
        },
    ]);
});

it('reverseGeocode maps API shape to Place', async () => {
    // Stub a single Nominatim place for reverseGeocode
    (global.fetch as jest.Mock).mockResolvedValue({
        json: async () => ({ place_id: 999, display_name: 'Some Place' }),
    });

    const out = await reverseGeocode(1.23, 4.56);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    // Coordinates come from the input; label and ID come from the API payload
    expect(out).toEqual({
        id: '999',
        name: 'Some Place',
        lat: 1.23,
        lng: 4.56,
        display: 'Some Place',
    });
});
