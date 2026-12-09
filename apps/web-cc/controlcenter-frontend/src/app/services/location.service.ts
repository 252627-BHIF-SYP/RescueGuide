import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';

export interface Notruf {
  userId: string;
  latitude: number;
  longitude: number;
}

export interface ReverseGeocodeResponse {
  address: string | null;
}

@Injectable({ providedIn: 'root' })
export class LocationService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/Location`;

  getLocations(): Observable<Notruf[]> {
    console.log('Using API URL:', this.apiUrl);
    return this.http.get<Notruf[]>(`${this.apiUrl}`);
  }

  reverseGeocode(lat: number, lng: number): Observable<ReverseGeocodeResponse> {
    return this.http.get<ReverseGeocodeResponse>(`${this.apiUrl}/reverse-geocode`, {
      params: { lat: String(lat), lng: String(lng) },
    });
  }
}