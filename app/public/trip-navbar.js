function loadTripNavigation(activePage) {
  let tripId = new URLSearchParams(window.location.search).get("tripId");

  fetch("/trip-navbar.html")
    .then((response) => {
      return response.text();
    })
    .then((html) => {
      let documentCopy = new DOMParser().parseFromString(html, "text/html");

      let header = documentCopy.querySelector(".trip-page-header");

      let navigation = documentCopy.querySelector(".trip-navigation");

      document.getElementById("trip-header").appendChild(header);

      document.getElementById("trip-header").appendChild(navigation);

      document.getElementById("overview-link").href =
        "/trip.html?tripId=" + tripId;

      document.getElementById("travel-link").href =
        "/travel.html?tripId=" + tripId;

      document.getElementById("expenses-link").href =
        "/trip-details.html?tripId=" + encodeURIComponent(tripId);

      document.getElementById("receipts-link").href =
        "/receipts.html?tripId=" + encodeURIComponent(tripId);

      if (activePage == "receipts") {
        document.getElementById("receipts-link").classList.add("active-trip-link");
        document.getElementById("receipts-link").setAttribute("aria-current", "page");
      }
      document.getElementById("members-link").href =
        "/members.html?tripId=" + encodeURIComponent(tripId);

      document.getElementById("itinerary-link").href =
	"/itinerary.html?tripId=" + encodeURIComponent(tripId);

      if (activePage == "expenses") {
        document.getElementById("expenses-link").classList.add("active-trip-link");
        document.getElementById("expenses-link").setAttribute("aria-current", "page");
      }

      if (activePage == "overview") {
        document
          .getElementById("overview-link")
          .classList.add("active-trip-link");
      }

      if (activePage == "travel") {
        document
          .getElementById("travel-link")
          .classList.add("active-trip-link");
      }

      if (activePage == "members") {
        document
	  .getElementById("members-link")
	  .classList.add("active-trip-link");
      }

      if (activePage == "itinerary") {
	document
	   .getElementById("itinerary-link")
	   .classList.add("active-trip-link");
      }


      return fetch("/api/trips/" + tripId);
    })
    .then((response) => {
      return response.json();
    })
    .then((body) => {
      document.getElementById("trip-name").textContent = body.trip_name;

      document.getElementById("trip-destination").textContent =
        body.destination;

      let startDate = body.start_date.substring(0, 10);

      let endDate = body.end_date.substring(0, 10);

      document.getElementById("trip-dates").textContent =
        startDate + " to " + endDate;
    })
    .catch((error) => {
      console.log(error);
    });
}
