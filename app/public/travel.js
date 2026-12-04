let tripId = new URLSearchParams(window.location.search).get("tripId") || 1;

let origin = document.getElementById("origin");

let searchButton = document.getElementById("search-flights");

let message = document.getElementById("message");
let flightResults = document.getElementById("flight-results");

let hotelCheckIn = document.getElementById("hotel-check-in");
let hotelCheckOut = document.getElementById("hotel-check-out");
let searchHotelsButton = document.getElementById("search-hotels");

let hotelMessage = document.getElementById("hotel-message");
let hotelResults = document.getElementById("hotel-results");
let searchActivitiesButton = document.getElementById("search-activities");

let activityMessage = document.getElementById("activity-message");
let activityResults = document.getElementById("activity-results");

let tripStartDate = "";
let tripEndDate = "";
let tripMemberCount = 1;
let tripLocation = "";

// Only save a price when the result gives a single USD amount.
function travelPrice(value) {
  if (value == null) return null;
  let text = String(value).trim();
  if (text.toLowerCase() == "free") return 0;
  if (!/^(?:USD\s*|\$\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*USD)?$/.test(text)) {
    return null;
  }
  let amount = Number(text.replace(/USD/g, "").replace("$", "").replace(/,/g, "").trim());
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

function formatTime(dateTime) {
  let time = dateTime.substring(11, 16);

  let hour = Number(time.substring(0, 2));
  let minute = time.substring(3, 5);

  let ending = "AM";

  if (hour >= 12) {
    ending = "PM";
  }

  if (hour > 12) {
    hour = hour - 12;
  }

  if (hour == 0) {
    hour = 12;
  }

  return hour + ":" + minute + " " + ending;
}

function formatDuration(duration) {
  let value = duration.substring(2);

  value = value.replace("H", "h ");
  value = value.replace("M", "m");

  return value;
}

// Load top navbar
fetch("/navbar.html")
  .then((response) => {
    return response.text();
  })
  .then((html) => {
    let documentCopy = new DOMParser().parseFromString(html, "text/html");

    let navbar = documentCopy.querySelector("nav");

    document.getElementById("navbar").appendChild(navbar);

    document.getElementById("logout").addEventListener("click", () => {
      fetch("/logout", {
        method: "POST",
      }).then(() => {
        window.location.href = "/login.html";
      });
    });
  })
  .catch((error) => {
    console.log(error);
  });

// Load trip information
fetch("/api/trips/" + tripId)
  .then((response) => {
    return response.json();
  })
  .then((body) => {
    tripStartDate = body.start_date.substring(0, 10);

    tripEndDate = body.end_date.substring(0, 10);

    hotelCheckIn.min = tripStartDate;
    hotelCheckIn.max = tripEndDate;
    hotelCheckIn.value = tripStartDate;
    hotelCheckOut.min = tripStartDate;
    hotelCheckOut.max = tripEndDate;
    hotelCheckOut.value = tripEndDate;

    tripMemberCount = body.member_count;

    tripLocation = body.destination;
  })
  .catch((error) => {
    console.log(error);
  });

// Load shared trip navigation
loadTripNavigation("travel");

// Search flights
searchButton.addEventListener("click", () => {
  message.textContent = "";
  flightResults.textContent = "";

  let originValue = origin.value;

  let url =
    "/api/trips/" +
    tripId +
    "/flights?origin=" +
    originValue +
    "&travelers=" +
    tripMemberCount;

  fetch(url)
    .then((response) => {
      return response.json();
    })
    .then((body) => {
      if (body.error) {
        message.textContent = body.error;
      } else if (body.flights.length == 0) {
        message.textContent = "No flights found";
      } else {
        for (let i = 0; i < body.flights.length; i++) {
          let flight = body.flights[i];

          let flightDiv = document.createElement("div");

          let airline = document.createElement("h3");
          airline.textContent = flight.airline;

          let price = document.createElement("p");
          let fareType = "One-way total";
          if (flight.returning != null) {
            fareType = "Round-trip total";
          }
          price.textContent = fareType + " for " + tripMemberCount +
            " traveler(s): $" + flight.price + " " + flight.currency;

          flightDiv.append(airline);
          flightDiv.append(price);

          if (flight.outbound != null) {
            let outboundTitle = document.createElement("h4");
            outboundTitle.textContent = "Outbound";

            let outboundRoute = document.createElement("p");
            outboundRoute.textContent =
              flight.outbound.origin + " to " + flight.outbound.destination;

            let outboundTimes = document.createElement("p");
            outboundTimes.textContent =
              "Depart: " +
              formatTime(flight.outbound.departing_at) +
              " | Arrive: " +
              formatTime(flight.outbound.arriving_at);

            let outboundInfo = document.createElement("p");

            if (flight.outbound.stops == 0) {
              outboundInfo.textContent =
                formatDuration(flight.outbound.duration) + " | Nonstop";
            } else {
              outboundInfo.textContent =
                formatDuration(flight.outbound.duration) +
                " | " +
                flight.outbound.stops +
                " stop(s)";
            }

            flightDiv.append(outboundTitle);
            flightDiv.append(outboundRoute);
            flightDiv.append(outboundTimes);
            flightDiv.append(outboundInfo);
          }

          if (flight.returning != null) {
            let returnTitle = document.createElement("h4");
            returnTitle.textContent = "Return";

            let returnRoute = document.createElement("p");
            returnRoute.textContent =
              flight.returning.origin + " to " + flight.returning.destination;

            let returnTimes = document.createElement("p");
            returnTimes.textContent =
              "Depart: " +
              formatTime(flight.returning.departing_at) +
              " | Arrive: " +
              formatTime(flight.returning.arriving_at);

            let returnInfo = document.createElement("p");

            if (flight.returning.stops == 0) {
              returnInfo.textContent =
                formatDuration(flight.returning.duration) + " | Nonstop";
            } else {
              returnInfo.textContent =
                formatDuration(flight.returning.duration) +
                " | " +
                flight.returning.stops +
                " stop(s)";
            }

            flightDiv.append(returnTitle);
            flightDiv.append(returnRoute);
            flightDiv.append(returnTimes);
            flightDiv.append(returnInfo);
          }

          let addButton = document.createElement("button");
          addButton.textContent = "Add to Trip";
          addButton.className = "add-trip-button";

          addButton.addEventListener("click", () => {
            if (addButton.disabled) return;
            let outboundRoute =
              flight.outbound.origin + " to " + flight.outbound.destination;
            let returnRoute = null;
            if (flight.returning != null) {
              returnRoute = flight.returning.origin + " to " + flight.returning.destination;
            }

            addButton.disabled = true;
            message.textContent = "";
            fetch("/api/trips/" + tripId + "/flights", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                airline: flight.airline,
                price: Number(flight.price),
                outboundRoute: outboundRoute,
                returnRoute: returnRoute,
                outbound: {
                  departing_at: flight.outbound.departing_at,
                  arriving_at: flight.outbound.arriving_at,
                },
                returning: flight.returning ? {
                  departing_at: flight.returning.departing_at,
                  arriving_at: flight.returning.arriving_at,
                } : null,
              }),
            })
              .then((response) => {
                return response.json();
              })
              .then((body) => {
                if (body.message == "Event added successfully") {
                  addButton.textContent = body.alreadyAdded ? "Already added" : "Added";
                  message.textContent = body.alreadyAdded ? "This flight is already in the trip." :
                    "Saved flight fare: $" + flight.price + " " + flight.currency;
                } else {
                  message.textContent = body.error || "Could not add flight.";
                  addButton.disabled = false;
                }
              })
              .catch(() => {
                message.textContent = "Could not add flight.";
                addButton.disabled = false;
              });
          });

          flightDiv.append(addButton);

          flightResults.append(flightDiv);
        }
      }
    })
    .catch((error) => {
      console.log(error);
    });
});

// Search hotels
searchHotelsButton.addEventListener("click", () => {
  hotelMessage.textContent = "";
  hotelResults.textContent = "";

  let checkIn = hotelCheckIn.value;
  let checkOut = hotelCheckOut.value;

  if (!checkIn || !checkOut) {
    hotelMessage.textContent = "Please enter check-in and check-out dates";
    return;
  }

  if (checkOut <= checkIn) {
    hotelMessage.textContent = "Check-out must be after check-in";
    return;
  }

  if (!tripStartDate || !tripEndDate || checkIn < tripStartDate || checkOut > tripEndDate) {
    hotelMessage.textContent = "Hotel dates must be within the trip dates";
    return;
  }

  let url = "/api/trips/" + tripId + "/hotels?guests=" + tripMemberCount +
    "&checkIn=" + checkIn + "&checkOut=" + checkOut;

  fetch(url)
    .then((response) => {
      return response.json();
    })
    .then((body) => {
      if (body.error) {
        hotelMessage.textContent = body.error;
      } else if (body.hotels.length == 0) {
        hotelMessage.textContent = "No hotels found";
      } else {
        for (let i = 0; i < body.hotels.length; i++) {
          let hotel = body.hotels[i];

          let hotelDiv = document.createElement("div");

          let name = document.createElement("h3");
          name.textContent = hotel.name;

          hotelDiv.append(name);

          let stayDates = document.createElement("p");
          stayDates.textContent = "Stay: " + checkIn + " to " + checkOut;
          hotelDiv.append(stayDates);

          if (hotel.hotel_class != null) {
            let hotelClass = document.createElement("p");

            hotelClass.textContent = "Hotel Class: " + hotel.hotel_class;

            hotelDiv.append(hotelClass);
          }

          if (hotel.rating != null) {
            let rating = document.createElement("p");

            rating.textContent = "Rating: " + hotel.rating;

            if (hotel.reviews != null) {
              rating.textContent += " (" + hotel.reviews + " reviews)";
            }

            hotelDiv.append(rating);
          }

          if (hotel.nightly_price != null) {
            let nightlyPrice = document.createElement("p");

            nightlyPrice.textContent = "Nightly Price: " + hotel.nightly_price;

            hotelDiv.append(nightlyPrice);
          }

          let hotelPrice = travelPrice(hotel.total_price);
          let totalPrice = document.createElement("p");
          if (hotelPrice != null) {
            totalPrice.textContent = "Stay total: $" + hotelPrice.toFixed(2) + " USD";
          } else {
            totalPrice.textContent = "Stay total: Price not available";
          }
          hotelDiv.append(totalPrice);

          if (hotel.check_in_time != null) {
            let checkInTime = document.createElement("p");

            checkInTime.textContent = "Check In: " + hotel.check_in_time;

            hotelDiv.append(checkInTime);
          }

          if (hotel.check_out_time != null) {
            let checkOutTime = document.createElement("p");

            checkOutTime.textContent = "Check Out: " + hotel.check_out_time;

            hotelDiv.append(checkOutTime);
          }

          let addButton = document.createElement("button");
          addButton.textContent = "Add to Trip";
          addButton.className = "add-trip-button";

          addButton.addEventListener("click", () => {
            if (addButton.disabled) return;
            addButton.disabled = true;
            hotelMessage.textContent = "";

            fetch("/addEvent", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                tripId: Number(tripId),
                eventName: hotel.name,
                eventCategory: "Hotel",
                eventTotalPrice: hotelPrice,
                preventDuplicate: true,
                eventStartDate: checkIn,
                eventEndDate: checkOut,

                eventLocation: tripLocation,
              }),
            })
              .then((response) => {
                return response.json();
              })
              .then((body) => {
                if (body.message == "Event added successfully") {
                  addButton.textContent = body.alreadyAdded ? "Already added" : "Added";
                  hotelMessage.textContent = body.alreadyAdded ? "This hotel stay is already in the trip." :
                    "Hotel added for " + checkIn + " to " + checkOut + ".";
                } else {
                  hotelMessage.textContent = body.error || body.message || "Could not add hotel.";
                  addButton.disabled = false;
                }
              })
              .catch((error) => {
                hotelMessage.textContent = "Could not add hotel. Please try again.";
                addButton.disabled = false;
              });
          });

          hotelDiv.append(addButton);

          hotelResults.append(hotelDiv);
        }
      }
    })
    .catch((error) => {
      console.log(error);
    });
});

// Search activities
searchActivitiesButton.addEventListener("click", () => {
  activityMessage.textContent = "";
  activityResults.textContent = "";

  let url = "/api/trips/" + tripId + "/activities";

  fetch(url)
    .then((response) => {
      return response.json();
    })
    .then((body) => {
      if (body.error) {
        activityMessage.textContent = body.error;
      } else if (body.activities.length == 0) {
        activityMessage.textContent = body.message || "No activities found for your trip dates.";
      } else {
        for (let i = 0; i < body.activities.length; i++) {
          let activity = body.activities[i];

          let activityDiv = document.createElement("div");

          let title = document.createElement("h3");
          title.textContent = activity.title;

          activityDiv.append(title);

          if (activity.date != null) {
            let date = document.createElement("p");
            date.textContent = "Date: " + activity.date;

            activityDiv.append(date);
          }

          if (activity.time != null) {
            let time = document.createElement("p");
            time.textContent = "Time: " + activity.time;

            activityDiv.append(time);
          }

          if (activity.venue != null) {
            let venue = document.createElement("p");
            venue.textContent = "Venue: " + activity.venue;

            activityDiv.append(venue);
          }

          if (activity.address != null) {
            let address = document.createElement("p");
            address.textContent = "Location: " + activity.address;

            activityDiv.append(address);
          }

          let price = document.createElement("p");

          let activityPrice = travelPrice(activity.price);
          if (activityPrice != null) {
            price.textContent = "Price: $" + activityPrice.toFixed(2) + " USD";
          } else {
            price.textContent = "Price: Not available";
          }

          activityDiv.append(price);

          let addButton = document.createElement("button");
          addButton.textContent = "Add to Trip";
          addButton.className = "add-trip-button";

          addButton.addEventListener("click", () => {
            if (addButton.disabled) return;
            addButton.disabled = true;
            activityMessage.textContent = "";

            let activityLocation = tripLocation;

            if (activity.venue != null) {
              activityLocation = activity.venue;
            }

            if (activity.address != null) {
              activityLocation = activity.address;
            }

            fetch("/addEvent", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                tripId: Number(tripId),
                eventName: activity.title,
                eventCategory: "Excursion",
                eventTotalPrice: activityPrice,
                preventDuplicate: true,
                eventStartDate: activity.start_date,
                eventEndDate: activity.start_date,
                eventLocation: activityLocation,
              }),
            })
              .then((response) => {
                return response.json();
              })
              .then((body) => {
                if (body.message == "Event added successfully") {
                  addButton.textContent = body.alreadyAdded ? "Already added" : "Added";
                  activityMessage.textContent = body.alreadyAdded ? "This activity is already in the trip." :
                    "Activity added to the trip.";
                } else {
                  activityMessage.textContent = body.error || body.message || "Could not add activity.";
                  addButton.disabled = false;
                }
              })
              .catch((error) => {
                activityMessage.textContent = "Could not add activity. Please try again.";
                addButton.disabled = false;
              });
          });

          activityDiv.append(addButton);

          activityResults.append(activityDiv);
        }
      }
    })
    .catch((error) => {
      console.log(error);
    });
});
