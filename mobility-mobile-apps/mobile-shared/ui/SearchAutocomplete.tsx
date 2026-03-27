import React, { useEffect, useState } from 'react';
import { View, TextInput, FlatList, TouchableOpacity, Text } from 'react-native';
import { searchPlaces, Place } from '../places/nominatim';
import { useDebounce } from '../hooks/useDebounce';

/**
 * Search input with autocomplete backed by Nominatim.
 *
 * Debounces user input, fetches place suggestions, and calls `onPick` when the user selects one of
 * the results.
 */
export function SearchAutocomplete({ placeholder, onPick, style }: {
  placeholder: string;
  onPick: (p: Place) => void;
  style?: any
}) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [focused, setFocused] = useState(false);
  const deb = useDebounce(query, 300);

  useEffect(() => {
    let cancel = false;
    (async () => {
      // Skip network calls for very short queries
      if (!deb || deb.length < 3) { setSuggestions([]); return; }
      const res = await searchPlaces(deb);
      if (!cancel) setSuggestions(res);
    })();
    // Ignore late responses if the query changes or the component unmounts
    return () => { cancel = true; };
  }, [deb]);

  return (
      <View style={[{ width: '100%' }, style]}>
        <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={placeholder}
            onFocus={() => setFocused(true)}
            style={{
              borderWidth: 1,
              borderColor: '#ccc',
              padding: 10,
              borderRadius: 8,
              backgroundColor: 'white'
            }}
        />
        {focused && suggestions.length > 0 && (
            <FlatList
                data={suggestions}
                keyExtractor={(i) => i.id}
                style={{
                  maxHeight: 200,
                  backgroundColor: 'white',
                  borderWidth: 1,
                  borderColor: '#eee',
                  borderRadius: 8,
                  marginTop: 6
                }}
                renderItem={({ item }) => (
                    <TouchableOpacity
                        onPress={() => {
                          onPick(item);
                          setSuggestions([]);
                          setQuery(item.display);
                          setFocused(false);
                        }}
                    >
                      <Text style={{ padding: 10 }}>{item.display}</Text>
                    </TouchableOpacity>
                )}
            />
        )}
      </View>
  );
}
