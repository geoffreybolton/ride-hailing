import { gql } from '@apollo/client';

// Driver dispatch and offer subscriptions
export const SUB_DISPATCH = gql`
  subscription {
    dispatchOffers {
      offerId
      driverEtaSec
      expiresAt
      ride {
        id
        status
        riderId
        pickup { lat lng }
        dropoff { lat lng }
        # priceQuote is a Money value with amount and currency
        priceQuote { amount currency }
      }
    }
  }
`;

// Driver presence
export const MUT_GO_ONLINE = gql`
  mutation($idempotencyKey: String!) {
    goOnline(idempotencyKey: $idempotencyKey)
  }
`;

export const MUT_GO_OFFLINE = gql`
  mutation($idempotencyKey: String!) {
    goOffline(idempotencyKey: $idempotencyKey)
  }
`;

// Offer lifecycle
export const MUT_ACCEPT = gql`
  mutation($rideId: ID!, $offerId: UUID!, $idempotencyKey: String!) {
    acceptRide(rideId: $rideId, offerId: $offerId, idempotencyKey: $idempotencyKey)
  }
`;

export const MUT_DECLINE = gql`
  mutation($rideId: ID!, $offerId: UUID!) {
    declineOffer(rideId: $rideId, offerId: $offerId)
  }
`;

// Ride status and lifecycle mutations
export const SUB_RIDE = gql`
  subscription($rideId: ID!) {
    rideUpdates(rideId: $rideId) {
      id
      status
      driverId
      riderId
      etaDriverArrivalSec
    }
  }
`;

export const MUT_ARRIVE = gql`
  mutation($rideId: ID!, $idempotencyKey: String!) {
    arriveAtPickup(rideId: $rideId, idempotencyKey: $idempotencyKey)
  }
`;

export const MUT_START = gql`
  mutation($rideId: ID!, $idempotencyKey: String!) {
    startRide(rideId: $rideId, idempotencyKey: $idempotencyKey)
  }
`;

export const MUT_COMPLETE = gql`
  mutation($rideId: ID!, $meterJSON: JSON, $idempotencyKey: String!) {
    completeRide(rideId: $rideId, meterJSON: $meterJSON, idempotencyKey: $idempotencyKey)
  }
`;

// Rider pricing and request helpers
export const Q_PRICE = gql`
  query($pickup: PointInput!, $dropoff: PointInput!) {
    priceQuote(pickup: $pickup, dropoff: $dropoff) {
      amount
      currency
    }
  }
`;

export const MUT_REQUEST = gql`
  mutation($input: RideRequestInput!) {
    requestRide(input: $input) { id riderId status }
  }
`;

export const MUT_CANCEL = gql`
  mutation($rideId: ID!, $idempotencyKey: String!) {
    cancelRide(rideId: $rideId, idempotencyKey: $idempotencyKey)
  }
`;

// Chat between rider and driver
export const SUB_CHAT = gql`
  subscription($rideId: ID!) {
    chat(rideId: $rideId) { id fromUserId body sentAt }
  }
`;

export const MUT_CHAT = gql`
  mutation($rideId: ID!, $body: String!) {
    sendChat(rideId: $rideId, body: $body) { id fromUserId body sentAt }
  }
`;

// Mobile config for location sampling
export const Q_MOBILE_CONFIG = gql`
  query($role: Role!) {
    mobileConfig(role: $role) {
      location {
        inTripHz
        idleHz
        minDistanceMeters
        highAccuracy
        ttlSec
      }
    }
  }
`;

export const SUB_CONFIG = gql`
  subscription {
    mobileConfigUpdated {
      location {
        inTripHz
        idleHz
        minDistanceMeters
        highAccuracy
        ttlSec
      }
    }
  }
`;

export const MUT_REGISTER_PUSH = gql`
  mutation($token: String!, $platform: String!, $appVersion: String) {
    registerDeviceToken(token: $token, platform: $platform, appVersion: $appVersion)
  }
`;
