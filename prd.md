Website: web + mobile
Backend: cloudflare
Website name: biacwater.cloudflare.com

App Goal:

- Easy way to check rowing conditions at biac to ensure when it's safe to row

Requirements:

- P0: One-stop shop to check all P0 conditions that affect rowing
- P0: Identify local tide at redwood city, wharf 5. Use tide information and how to display tide information from [freetides.com](https://freetides.com/california/san-francisco-bay/redwood-city-wharf-5)
  - Display when high and low tide is, when incoming/outgoing
  - Display hourly breakdown of tide graph, similar to freetides.com format
  - Graph and tide information updates if date picker is updated
- P0: Provide wind speed (typically we only row if wind is 0-5 mph)
  - Hourly breakdown of wind
  - Wind direction
  - [wharf-5-rwc-source](https://www.windfinder.com/forecast/redwood_city_wharf_5)
- P0: Enable date selection and have corresponding conditions update to selected date
- P0: Support displaying draggable minute by minute update of all categories
- P1: Identify temperature
  - Hourly breakdown of temperature
- P1: Provide precipitation type + levels
- P1: Display info source so people can verify/fact check where data is coming from. (P1) Add clickable sources for if they want to view more details.

Success criteria:

1. Display and pull all data info into a single page
2. Display info that's mobile + web friendly.
3. Expected flow: Default information to 'now' based on when users land. If users select a date, all data is synced to selected date for users to know if it's safe to row.
4. Failure case: data does not load, and is hard to consume and use.
5. Hard-code all data forecasts to pull data from redwood city wharf 5
6. Create a netlify or cloudflare link that points to the main domain: biacwater for anyone to access
7. Ensure all calls and requests + maintanence is free and no charge.

Design requirements:

1. Each data type will have a hero metric shown
2. Every data will share the same data metric interface where there's: metric title, hero metric, metric source, metric graph
3. Every data will conform to the same interface and supports: returning metric at a queried point in time, as triggered via: default time, selected time, and draggable time (on the hour of selected day)
4. Data format structure will be reused and resized to stack on top of each other depending on window size/dimensions
5. All fonts and styles will be standardized and maintained in the same file to be reused across the website
6. Data sources should be agnostic of data type, so if a data source is ever 'down,' there can be backup api queries we can call for the information we want

Rough Sys Design Thoughts:

Web Visit > ForecastData API Call (client)> WeatherService < > DataSources

- Prioritize loading hero metrics: tide / wind (and other p1 metrics) right now
- Async load hourly breakdown per metric
- As thumb or cursor drags across graph, display loaded data to the right of the cursor in an easily consumable form. As data comes in, have the data summarized as users scroll.
- If user taps on an hour, have a line cut down all graphs to identify and display what the weather forecast is at that point in time

data types:
Time:

- LocalTime (time zone)
- EstimatedTime

ForecastType:

- Wind
  - Wind gusts (max kts)
  - Wind speed (kts)
- Temperature
- Tide
  - Height
  - Type (Rising, Falling, High, Low)
- Precipitation
- Sunrise
- Sunset
- WeatherType: Cloudy, Sunny, Fog, etc.

fn calls:

- currentConditions(): returns all hero metrics
  - forecast: (forecastType, amount, unit, metadata)
    - i.e. (wind, 3, kts, west) or (temperature, 12, celcius)
  - temperature
- forecast(weatherType, time_period [or time?]) -> ForecastConditions
