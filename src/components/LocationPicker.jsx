import { Component, useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const icon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

// Sri Lanka, used as the starting view until a point is picked.
const START = { center: [7.8731, 80.7718], zoom: 7 };

// Turns picked coordinates into a readable place name (OpenStreetMap Nominatim; only the coordinates are sent).
async function placeName(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${lat}&lon=${lng}`);
    if (!res.ok) return "";
    const data = await res.json();
    const a = data.address || {};
    const parts = [a.village || a.town || a.city || a.suburb, a.state_district || a.county, a.state].filter(Boolean);
    return parts.length ? [...new Set(parts)].join(", ") : data.display_name || "";
  } catch {
    return "";
  }
}

/**
 * Click the map (or drag the pin) to choose a property location.
 * onChange({ latitude, longitude, name }) - name is the looked-up place name ("" if the lookup failed).
 */
function LocationMap({ latitude, longitude, onChange, height = 260 }) {
  const el = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: true }).setView(START.center, START.zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map.current);

    const pick = async (lat, lng) => {
      const latitude = Number(lat.toFixed(6));
      const longitude = Number(lng.toFixed(6));
      onChangeRef.current({ latitude, longitude, name: "" });
      const name = await placeName(latitude, longitude);
      if (name) onChangeRef.current({ latitude, longitude, name });
    };

    map.current.on("click", (e) => {
      if (!marker.current) {
        marker.current = L.marker(e.latlng, { icon, draggable: true }).addTo(map.current);
        marker.current.on("dragend", () => {
          const p = marker.current.getLatLng();
          pick(p.lat, p.lng);
        });
      } else {
        marker.current.setLatLng(e.latlng);
      }
      pick(e.latlng.lat, e.latlng.lng);
    });

    return () => {
      map.current.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  // Clear the pin when the form is reset.
  useEffect(() => {
    if (latitude === "" || latitude == null || longitude === "" || longitude == null) {
      if (marker.current) {
        marker.current.remove();
        marker.current = null;
      }
    }
  }, [latitude, longitude]);

  return (
    <div>
      <div ref={el} style={{ height }} className="w-full rounded-lg overflow-hidden border border-white/10 z-0" />
      <p className="mt-1 text-xs text-[#98a2c3]">
        {latitude !== "" && latitude != null
          ? `Pinned: ${latitude}, ${longitude}. Drag the pin to adjust.`
          : "Click the map to drop a pin on the property."}
      </p>
    </div>
  );
}

// If the map cannot load, the rest of the form must still work (the location can be typed instead).
class MapBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.warn("Location map failed to load:", err); }
  render() {
    return this.state.failed
      ? <p className="text-xs text-[#98a2c3]">The map could not load. Type the location above instead.</p>
      : this.props.children;
  }
}

export default function LocationPicker(props) {
  return <MapBoundary><LocationMap {...props} /></MapBoundary>;
}
