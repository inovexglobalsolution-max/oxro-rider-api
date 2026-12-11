import { deliveryZoneCatalog } from './catalog_data.js';
export const shiftSlots = [
  { id:'breakfast-v2', name:'Breakfast', startHour:7, startMinute:0, capacity:3, surge:0, lengthMinutes:240 },
  { id:'lunch-v2', name:'Lunch', startHour:11, startMinute:0, capacity:4, surge:15, lengthMinutes:240 },
  { id:'lunch-12-v2', name:'Lunch', startHour:12, startMinute:0, capacity:4, surge:15, lengthMinutes:120 },
  { id:'lunch-14-v2', name:'Lunch', startHour:14, startMinute:0, capacity:4, surge:0, lengthMinutes:60 },
  { id:'snacks-v2', name:'Snacks', startHour:15, startMinute:0, capacity:6, surge:0, lengthMinutes:180 },
  { id:'dinner-v2', name:'Dinner', startHour:18, startMinute:0, capacity:4, surge:25, lengthMinutes:300 },
  { id:'night-v2', name:'Late Night', startHour:23, startMinute:0, capacity:4, surge:30, lengthMinutes:240 },
];
export const legacyShiftSlots = [
  { id:'morning', name:'Morning Breakfast', startHour:7, startMinute:0, capacity:3, surge:0, lengthMinutes:240 },
  { id:'lunch', name:'Lunch Peak', startHour:11, startMinute:0, capacity:4, surge:15, lengthMinutes:240 },
  { id:'evening', name:'Evening Snacks', startHour:15, startMinute:0, capacity:6, surge:0, lengthMinutes:240 },
  { id:'dinner', name:'Dinner Peak', startHour:19, startMinute:0, capacity:4, surge:25, lengthMinutes:240 },
  { id:'latenight', name:'Late Night', startHour:23, startMinute:0, capacity:4, surge:30, lengthMinutes:240 },
];
export const demandZones = [
  {
    id: 'Namakkal/Namakkal',
    district: 'Namakkal',
    name: 'Namakkal',
    label: 'Sample service area',
    center: { lat: 11.235, lng: 78.168 },
    zoom: 12.2,
    boundary: [
      { lat: 11.210, lng: 78.160 },
      { lat: 11.214, lng: 78.151 },
      { lat: 11.237, lng: 78.149 },
      { lat: 11.260, lng: 78.157 },
      { lat: 11.267, lng: 78.174 },
      { lat: 11.255, lng: 78.185 },
      { lat: 11.231, lng: 78.187 },
      { lat: 11.211, lng: 78.177 },
      { lat: 11.210, lng: 78.160 },
    ],
  },
];
export { deliveryZoneCatalog };
