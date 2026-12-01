$(function () {
  "use strict";

  const USER_STORAGE_KEY = "curtaincall_user";
  const GUEST_WATCHLIST_KEY = "curtaincall_guest_watchlist";
  const PRODUCTION_API_URL = "https://curtaincall-api.onrender.com";

  const DEPARTMENTS = [
    "Special Effects",
    "Make Up",
    "Costume Designer",
    "Cinematography",
    "Original Score",
    "Production Design",
    "Sound Design",
    "Directing",
    "Film Editing",
  ];

  let cachedGenres = null;
  let pendingReviewMovie = null;
  let lastFocusedBeforeModal = null;

  function getApiBaseUrl() {
    if (window.CURTAINCALL_API_URL) {
      return window.CURTAINCALL_API_URL.replace(/\/+$/, "");
    }
    return PRODUCTION_API_URL;
  }

  function callApi(path, method, payload) {
    const ajaxOptions = {
      url: getApiBaseUrl() + path,
      method: method || "GET",
      dataType: "json",
      contentType: "application/json",
    };
    if (payload !== undefined) {
      ajaxOptions.data = JSON.stringify(payload);
    }
// call API with error handling
    return new Promise(function (resolve, reject) {
      $.ajax(ajaxOptions)
        .done(function (data) {
          resolve(data);
        })
        .fail(function (jqXHR) {
          const responseJson = jqXHR.responseJSON;
          let message = "Unable to reach the Curtain Call API (" + getApiBaseUrl() + "). The server may be waking up—please wait a few seconds and try again.";
          if (jqXHR.status > 0) {
            if (responseJson && typeof responseJson.detail === "string") {
              message = responseJson.detail;
            } else if (responseJson && Array.isArray(responseJson.detail) && responseJson.detail.length > 0) {
              const first = responseJson.detail[0];
              const field = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : "";
              message = field ? field.replace(/_/g, " ") + ": " + first.msg : first.msg;
            } else {
              message = "Request failed with status " + jqXHR.status + ".";
            }
          }
          const err = new Error(message);
          err.status = jqXHR.status;
          reject(err);
        });
    });
  }
// API calls
  const API = {
    registerUser: function (data) {
      return callApi("/api/users/register", "POST", data);
    },
    loginUser: function (identifier, password) {
      return callApi("/api/users/login", "POST", { identifier: identifier, password: password });
    },
    getUser: function (userId) {
      return callApi("/api/users/" + encodeURIComponent(userId), "GET");
    },
    getUserStats: function (userId) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/stats", "GET");
    },
    updateUser: function (userId, data) {
      return callApi("/api/users/" + encodeURIComponent(userId), "PATCH", data);
    },
    getRecommendations: function (userId, limit) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/recommendations?limit=" + encodeURIComponent(limit || 10), "GET");
    },
    dismissMovie: function (userId, movieId) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/dismiss", "POST", { movie_id: movieId });
    },
    getWatchlist: function (userId) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/watchlist", "GET");
    },
    addToWatchlist: function (userId, movie) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/watchlist", "POST", movie);
    },
    removeFromWatchlist: function (userId, tmdbId) {
      return callApi("/api/users/" + encodeURIComponent(userId) + "/watchlist/" + encodeURIComponent(tmdbId), "DELETE");
    },
    getGenres: function () {
      return callApi("/api/movies/genres", "GET");
    },
    browseMovies: function (params) {
      const qs = new URLSearchParams();
      if (params.category) qs.set("category", params.category);
      if (params.genre_id) qs.set("genre_id", String(params.genre_id));
      if (params.sort_by) qs.set("sort_by", params.sort_by);
      qs.set("page", String(params.page || 1));
      return callApi("/api/movies/browse?" + qs.toString(), "GET");
    },
    searchMovies: function (query, page) {
      return callApi("/api/movies/search?q=" + encodeURIComponent(query) + "&page=" + encodeURIComponent(page || 1), "GET");
    },
    getMovieDetails: function (tmdbId) {
      return callApi("/api/movies/" + encodeURIComponent(tmdbId), "GET");
    },
    createReview: function (data) {
      return callApi("/api/reviews", "POST", data);
    },
    listReviews: function (params) {
      const qs = new URLSearchParams();
      if (params && params.userId) qs.set("user_id", params.userId);
      if (params && params.movieId) qs.set("movie_id", params.movieId);
      if (params && params.limit) qs.set("limit", String(params.limit));
      const str = qs.toString();
      return callApi("/api/reviews" + (str ? "?" + str : ""), "GET");
    },
    deleteReview: function (reviewId) {
      return callApi("/api/reviews/" + encodeURIComponent(reviewId), "DELETE");
    },
  };
// load user information from cache
  function loadUser() {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
// save user to cache
  function saveUser(user) {
    try {
      if (user) {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(USER_STORAGE_KEY);
      }
    } catch (e) {}
  }
// get watchlist items for current user
  function getWatchlistItems() {
    const user = loadUser();
    if (user && Array.isArray(user.watchlist)) {
      return user.watchlist;
    }
    try {
      const raw = localStorage.getItem(GUEST_WATCHLIST_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function isMovieInWatchlist(tmdbId) {
    return getWatchlistItems().some(function (item) {
      return String(item.tmdb_id) === String(tmdbId);
    });
  }

  async function toggleWatchlistMovie(movie) {
    const user = loadUser();
    const id = String(movie.tmdb_id);
    const alreadySaved = isMovieInWatchlist(id);

    if (user && user.id) {
      let updatedList;
      if (alreadySaved) {
        updatedList = await API.removeFromWatchlist(user.id, id);
      } else {
        updatedList = await API.addToWatchlist(user.id, {
          tmdb_id: id,
          title: movie.title,
          release_year: movie.release_year || null,
          poster_url: movie.poster_url || null,
          backdrop_url: movie.backdrop_url || null,
          vote_average: movie.vote_average !== undefined ? movie.vote_average : null,
          genres: movie.genres || [],
        });
      }
      user.watchlist = updatedList;
      saveUser(user);
      return !alreadySaved;
    }

    const guestList = getWatchlistItems();
    let nextList;
    if (alreadySaved) {
      nextList = guestList.filter(function (item) {
        return String(item.tmdb_id) !== id;
      });
    } else {
      nextList = [
        {
          tmdb_id: id,
          title: movie.title,
          release_year: movie.release_year || null,
          poster_url: movie.poster_url || null,
          backdrop_url: movie.backdrop_url || null,
          vote_average: movie.vote_average !== undefined ? movie.vote_average : null,
          genres: movie.genres || [],
          added_at: new Date().toISOString(),
        },
      ].concat(guestList);
    }
    try {
      localStorage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify(nextList));
    } catch (e) {}
    return !alreadySaved;
  }

  function announce(message) {
    $("#spa-announcer").text(message);
  }

  function showBanner($el, type, message) {
    const iconClass = type === "success" ? "fa-solid fa-circle-check" : "fa-solid fa-circle-exclamation";
    $el
      .attr("class", "auth-message " + type)
      .empty()
      .append($("<i>").addClass(iconClass).attr("aria-hidden", "true"))
      .append($("<span>").text(message))
      .prop("hidden", false);
  }

  function hideBanner($el) {
    $el.prop("hidden", true).empty();
  }

  function loadingMarkup(text) {
    return (
      '<div class="loading-state" role="status" aria-live="polite">' +
      '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>' +
      "<p>" +
      $("<div>").text(text).html() +
      "</p></div>"
    );
  }
// format date time
  function formatDateOnly(iso) {
    if (!iso) return "—";
    const parts = String(iso).split("T")[0].split("-");
    if (parts.length !== 3) return iso;
    const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return Number.isNaN(dt.getTime())
      ? iso
      : dt.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  }

  function formatTimestamp(iso, monthStyle) {
    if (!iso) return "—";
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime())
      ? iso
      : dt.toLocaleDateString(undefined, { year: "numeric", month: monthStyle || "long", day: "numeric" });
  }
// placeholder images for movies without posters or backdrops
  function placeholderPoster(title) {
    return "https://placehold.co/342x513/0a1026/e5b85c?text=" + encodeURIComponent(title || "Curtain Call");
  }

  function placeholderBackdrop(title) {
    return "https://placehold.co/480x270/0a1026/e5b85c?text=" + encodeURIComponent(title || "Curtain Call");
  }

  function renderTags($target, items, iconClass, emptyText) {
    $target.empty();
    if (!items || items.length === 0) {
      $target.append($("<span>").addClass("stat-empty").text(emptyText));
      return;
    }
    $.each(items, function (_, item) {
      const $tag = $("<span>").addClass("stat-tag");
      $tag.append($("<i>").addClass(iconClass).attr("aria-hidden", "true"));
      $tag.append($("<span>").text(item));
      $target.append($tag);
    });
  }
// error handling for image resizing issues
  function resizeImageToDataUrl(file, maxSize) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () {
        reject(new Error("Unable to read the selected image file."));
      };
      reader.onload = function () {
        const img = new Image();
        img.onerror = function () {
          reject(new Error("Selected file is not a valid image."));
        };
        img.onload = function () {
          const canvas = document.createElement("canvas");
          const size = Math.min(maxSize || 256, Math.max(img.width, img.height));
          canvas.width = size;
          canvas.height = size;
          const minSide = Math.min(img.width, img.height);
          canvas
            .getContext("2d")
            .drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
          resolve(canvas.toDataURL("image/jpeg", 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setupAutocomplete($input, $list, onSelect) {
    let timer = null;

    $input.on("input", function () {
      const query = $.trim($input.val());
      clearTimeout(timer);
      if (query.length < 2) {
        $list.prop("hidden", true).empty();
        $input.attr("aria-expanded", "false");
        return;
      }

      timer = setTimeout(async function () {
        try {
          const data = await API.searchMovies(query, 1);
          const matches = (data.results || []).slice(0, 6);
          if ($.trim($input.val()) !== query) return;
          $list.empty();
          if (matches.length === 0) {
            $list.prop("hidden", true);
            $input.attr("aria-expanded", "false");
            return;
          }
          $.each(matches, function (_, movie) {
            const $li = $("<li>").attr("role", "option");
            const $btn = $("<button>").attr("type", "button").addClass("autocomplete-item-btn");
            const $thumb = $("<img>")
              .addClass("autocomplete-thumb")
              .attr("src", movie.poster_url || placeholderPoster(movie.title))
              .attr("alt", "");
            const $meta = $("<div>").addClass("autocomplete-meta");
            $meta.append($("<strong>").text(movie.title));
            $meta.append(
              $("<span>")
                .addClass("autocomplete-year")
                .text((movie.release_year || "Unknown Year") + (movie.vote_average !== null ? " • TMDB " + movie.vote_average : ""))
            );
            $btn.append($thumb, $meta);
            $btn.on("click", function () {
              $list.prop("hidden", true).empty();
              $input.attr("aria-expanded", "false");
              onSelect(movie);
            });
            $li.append($btn);
            $list.append($li);
          });
          $list.prop("hidden", false);
          $input.attr("aria-expanded", "true");
        } catch (e) {
          $list.prop("hidden", true).empty();
          $input.attr("aria-expanded", "false");
        }
      }, 280);
    });

    $input.on("keydown", function (e) {
      if (e.key === "Escape") {
        $list.prop("hidden", true).empty();
        $input.attr("aria-expanded", "false");
      }
    });

    $(document).on("click.autocomplete", function (e) {
      if (!$(e.target).closest($input.parent()).length) {
        $list.prop("hidden", true);
        $input.attr("aria-expanded", "false");
      }
    });
  }
// close movie details
  function closeMovieModal() {
    $("#movie-modal-backdrop").prop("hidden", true);
    $("#movie-modal-body").empty();
    if (lastFocusedBeforeModal) {
      lastFocusedBeforeModal.focus();
      lastFocusedBeforeModal = null;
    }
  }
// open movie details with all options
  async function openMovieDetailsModal(tmdbId, onWatchlistChanged) {
    lastFocusedBeforeModal = document.activeElement;
    const $backdrop = $("#movie-modal-backdrop");
    const $body = $("#movie-modal-body");
    $body.html(loadingMarkup("Loading movie details, cast, and crew from TMDB..."));
    $backdrop.prop("hidden", false);
    $("#modal-close-btn").trigger("focus");

    try {
      const movie = await API.getMovieDetails(tmdbId);
      const saved = isMovieInWatchlist(movie.tmdb_id);

      $body.empty();

      const $hero = $("<div>").addClass("modal-hero");
      const $poster = $("<img>")
        .addClass("modal-poster")
        .attr("src", movie.poster_url || placeholderPoster(movie.title))
        .attr("alt", movie.title + " movie poster");

      const $info = $("<div>");
      $info.append(
        $("<h2>")
          .attr("id", "modal-movie-title")
          .addClass("modal-title")
          .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
      );
      if (movie.tagline) {
        $info.append($("<p>").addClass("modal-tagline").text('"' + movie.tagline + '"'));
      }

      const $meta = $("<div>").addClass("selected-movie-meta").css("margin", "10px 0");
      if (movie.genres && movie.genres.length > 0) {
        $meta.append($("<span>").text(movie.genres.join(" • ")));
      }
      if (movie.runtime) {
        $meta.append($("<span>").text(movie.runtime + " min"));
      }
      if (movie.vote_average !== null) {
        $meta.append(
          $("<span>")
            .addClass("tmdb-score-badge")
            .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
            .append(" TMDB " + movie.vote_average)
        );
      }
      $info.append($meta);
      $info.append($("<p>").addClass("selected-movie-overview").text(movie.overview || "No overview available."));

      const $actions = $("<div>").addClass("modal-actions");
      const $watchBtn = $("<button>")
        .attr("type", "button")
        .addClass("btn-details" + (saved ? " btn-saved" : ""))
        .attr("aria-pressed", String(saved));

      function updateWatchBtn(isSaved) {
        $watchBtn
          .toggleClass("btn-saved", isSaved)
          .attr("aria-pressed", String(isSaved))
          .empty()
          .append($("<i>").addClass(isSaved ? "fa-solid fa-bookmark" : "fa-regular fa-bookmark").attr("aria-hidden", "true"))
          .append(isSaved ? " In Watchlist" : " Add to Watchlist");
      }
      updateWatchBtn(saved);

      $watchBtn.on("click", async function () {
        $watchBtn.prop("disabled", true);
        try {
          const nowSaved = await toggleWatchlistMovie(movie);
          updateWatchBtn(nowSaved);
          announce(nowSaved ? movie.title + " added to watchlist." : movie.title + " removed from watchlist.");
          if (typeof onWatchlistChanged === "function") {
            onWatchlistChanged();
          }
        } catch (err) {
          showBanner($("#modal-error"), "error", err.message);
        } finally {
          $watchBtn.prop("disabled", false);
        }
      });

      const $reviewBtn = $("<button>")
        .attr("type", "button")
        .addClass("btn-details")
        .append($("<i>").addClass("fa-solid fa-pen").attr("aria-hidden", "true"))
        .append(" Write Review");
      $reviewBtn.on("click", function () {
        pendingReviewMovie = movie;
        closeMovieModal();
        navigate("reviews");
      });

      $actions.append($watchBtn, $reviewBtn);
      $info.append($actions);
      $info.append($("<div>").attr("id", "modal-error").addClass("auth-message").attr("role", "alert").prop("hidden", true));

      $hero.append($poster, $info);
      $body.append($hero);

      if (movie.cast && movie.cast.length > 0) {
        $body.append($("<h3>").addClass("modal-subheading").text("Top Cast"));
        const $castGrid = $("<div>").addClass("cast-grid");
        $.each(movie.cast, function (_, actor) {
          const $card = $("<div>").addClass("cast-card");
          $card.append($("<span>").addClass("cast-name").text(actor.name));
          $card.append($("<span>").addClass("cast-role").text(actor.character || "Cast"));
          $castGrid.append($card);
        });
        $body.append($castGrid);
      }

      if (movie.crew && movie.crew.length > 0) {
        $body.append($("<h3>").addClass("modal-subheading").text("Key Crew"));
        const $crewTags = $("<div>").addClass("tag-list");
        $.each(movie.crew, function (_, member) {
          const $tag = $("<span>").addClass("stat-tag");
          $tag.append($("<i>").addClass("fa-solid fa-user-tie").attr("aria-hidden", "true"));
          $tag.append($("<span>").text(member.name + " — " + member.job));
          $crewTags.append($tag);
        });
        $body.append($crewTags);
      }
    } catch (err) {
      $body.html(
        '<h2 id="modal-movie-title" class="modal-title">Movie Details Unavailable</h2>' +
          '<div class="auth-message error" role="alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i><span>' +
          $("<div>").text(err.message).html() +
          "</span></div>"
      );
    }
  }

  $("#modal-close-btn").on("click", closeMovieModal);
  $("#movie-modal-backdrop").on("click", function (e) {
    if (e.target === this) closeMovieModal();
  });
  $(document).on("keydown", function (e) {
    if (e.key === "Escape" && !$("#movie-modal-backdrop").prop("hidden")) {
      closeMovieModal();
    }
  });
// sign in and sign up view
  function renderAuthView($container, initialMode) {
    const html =
      '<div class="auth-tabs" role="tablist" aria-label="Account Access">' +
      '  <button type="button" id="tab-signin" class="auth-tab active" role="tab" aria-selected="true"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> Sign In</button>' +
      '  <button type="button" id="tab-signup" class="auth-tab" role="tab" aria-selected="false"><i class="fa-solid fa-user-plus" aria-hidden="true"></i> Create Account</button>' +
      "</div>" +
      '<div class="section-header"><h2 id="auth-heading" class="section-title">Welcome Back</h2><span class="header-divider" aria-hidden="true"></span></div>' +
      '<p id="auth-subtitle" class="auth-subtitle">Sign in with your Curtain Call username or email to access your reviews and recommendations.</p>' +
      '<div id="auth-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
      '<form id="signin-form" class="auth-form" novalidate>' +
      '  <div class="form-group"><label class="form-label" for="signin-identifier">Username or Email</label><div class="input-wrapper"><i class="fa-solid fa-user input-icon" aria-hidden="true"></i><input type="text" id="signin-identifier" class="form-input" placeholder="e.g. maya.chen" autocomplete="username" required></div></div>' +
      '  <div class="form-group"><label class="form-label" for="signin-password">Password</label><div class="input-wrapper"><i class="fa-solid fa-lock input-icon" aria-hidden="true"></i><input type="password" id="signin-password" class="form-input has-toggle" placeholder="Enter your password" autocomplete="current-password" required><button type="button" class="btn-toggle-password" data-target="signin-password" aria-label="Show password"><i class="fa-solid fa-eye" aria-hidden="true"></i></button></div></div>' +
      '  <button type="submit" id="signin-submit" class="btn-primary"><span>Sign In</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      "</form>" +
      '<form id="signup-form" class="auth-form" novalidate hidden>' +
      '  <div class="form-row">' +
      '    <div class="form-group"><label class="form-label" for="signup-first-name">First Name</label><div class="input-wrapper"><i class="fa-solid fa-id-card input-icon" aria-hidden="true"></i><input type="text" id="signup-first-name" class="form-input" placeholder="First name" autocomplete="given-name" required></div></div>' +
      '    <div class="form-group"><label class="form-label" for="signup-last-name">Last Name</label><div class="input-wrapper"><i class="fa-solid fa-id-card input-icon" aria-hidden="true"></i><input type="text" id="signup-last-name" class="form-input" placeholder="Last name" autocomplete="family-name" required></div></div>' +
      "  </div>" +
      '  <div class="form-group"><label class="form-label" for="signup-username">Username</label><div class="input-wrapper"><i class="fa-solid fa-at input-icon" aria-hidden="true"></i><input type="text" id="signup-username" class="form-input" placeholder="Choose a username" autocomplete="username" required></div><span class="form-hint">3–32 characters: letters, numbers, dots, underscores, or hyphens.</span></div>' +
      '  <div class="form-group"><label class="form-label" for="signup-email">Email Address</label><div class="input-wrapper"><i class="fa-solid fa-envelope input-icon" aria-hidden="true"></i><input type="email" id="signup-email" class="form-input" placeholder="you@example.com" autocomplete="email" required></div></div>' +
      '  <div class="form-group"><label class="form-label" for="signup-birthday">Birthday</label><div class="input-wrapper"><i class="fa-solid fa-cake-candles input-icon" aria-hidden="true"></i><input type="date" id="signup-birthday" class="form-input" autocomplete="bday" required></div></div>' +
      '  <div class="form-row">' +
      '    <div class="form-group"><label class="form-label" for="signup-password">Password</label><div class="input-wrapper"><i class="fa-solid fa-lock input-icon" aria-hidden="true"></i><input type="password" id="signup-password" class="form-input has-toggle" placeholder="Min. 8 characters" minlength="8" autocomplete="new-password" required><button type="button" class="btn-toggle-password" data-target="signup-password" aria-label="Show password"><i class="fa-solid fa-eye" aria-hidden="true"></i></button></div></div>' +
      '    <div class="form-group"><label class="form-label" for="signup-confirm-password">Confirm Password</label><div class="input-wrapper"><i class="fa-solid fa-shield-halved input-icon" aria-hidden="true"></i><input type="password" id="signup-confirm-password" class="form-input has-toggle" placeholder="Re-enter password" minlength="8" autocomplete="new-password" required><button type="button" class="btn-toggle-password" data-target="signup-confirm-password" aria-label="Show password"><i class="fa-solid fa-eye" aria-hidden="true"></i></button></div></div>' +
      "  </div>" +
      '  <button type="submit" id="signup-submit" class="btn-primary"><span>Create Account</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      "</form>";

    $container.html(html);

    const $msg = $("#auth-message");
    const $tabSignIn = $("#tab-signin");
    const $tabSignUp = $("#tab-signup");
    const $signInForm = $("#signin-form");
    const $signUpForm = $("#signup-form");

    function setMode(mode) {
      const isSignIn = mode !== "signup";
      hideBanner($msg);
      $tabSignIn.toggleClass("active", isSignIn).attr("aria-selected", String(isSignIn));
      $tabSignUp.toggleClass("active", !isSignIn).attr("aria-selected", String(!isSignIn));
      $signInForm.prop("hidden", !isSignIn);
      $signUpForm.prop("hidden", isSignIn);
      $("#auth-heading").text(isSignIn ? "Welcome Back" : "Create Account");
      $("#auth-subtitle").text(
        isSignIn
          ? "Sign in with your Curtain Call username or email to access your reviews and recommendations."
          : "Join Curtain Call to rate films, highlight standout crew departments, and track your favorites."
      );
      document.title = isSignIn ? "Curtain Call — Sign In" : "Curtain Call — Create Account";
    }

    $tabSignIn.on("click", function () {
      setMode("signin");
    });
    $tabSignUp.on("click", function () {
      setMode("signup");
    });
// pw visual toggle
    $container.find(".btn-toggle-password").on("click", function () {
      const $btn = $(this);
      const $input = $("#" + $btn.attr("data-target"));
      const showing = $input.attr("type") === "text";
      $input.attr("type", showing ? "password" : "text");
      $btn.attr("aria-label", showing ? "Show password" : "Hide password");
      $btn.find("i").attr("class", showing ? "fa-solid fa-eye" : "fa-solid fa-eye-slash");
    });

    $("#signup-birthday").attr("max", new Date().toISOString().split("T")[0]);

    $signInForm.on("submit", async function (e) {
      e.preventDefault();
      hideBanner($msg);
      const identifier = $.trim($("#signin-identifier").val());
      const password = $("#signin-password").val();
      if (!identifier || !password) {
        showBanner($msg, "error", "Please enter both your username/email and password.");
        return;
      }
      const $submit = $("#signin-submit");
      $submit.prop("disabled", true).find("span").text("Signing In...");
      try {
        const user = await API.loginUser(identifier, password);
        saveUser(user);
        showBanner($msg, "success", "Welcome back, " + user.first_name + "!");
        setTimeout(function () {
          navigate("home");
        }, 500);
      } catch (err) {
        showBanner($msg, "error", err.message);
        $submit.prop("disabled", false).find("span").text("Sign In");
      }
    });

    $signUpForm.on("submit", async function (e) {
      e.preventDefault();
      hideBanner($msg);
      const firstName = $.trim($("#signup-first-name").val());
      const lastName = $.trim($("#signup-last-name").val());
      const username = $.trim($("#signup-username").val());
      const email = $.trim($("#signup-email").val());
      const birthday = $("#signup-birthday").val();
      const password = $("#signup-password").val();
      const confirmPassword = $("#signup-confirm-password").val();

      if (!firstName || !lastName || !username || !email || !birthday || !password) {
        showBanner($msg, "error", "Please fill out all required fields.");
        return;
      }
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
        showBanner($msg, "error", "Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens.");
        return;
      }
      if (password.length < 8) {
        showBanner($msg, "error", "Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        showBanner($msg, "error", "Passwords do not match.");
        return;
      }

      const $submit = $("#signup-submit");
      $submit.prop("disabled", true).find("span").text("Creating Account...");
      try {
        const user = await API.registerUser({
          username: username,
          password: password,
          email: email,
          first_name: firstName,
          last_name: lastName,
          birthday: birthday,
        });
        saveUser(user);
        showBanner($msg, "success", "Account created for " + user.first_name + " " + user.last_name + "!");
        setTimeout(function () {
          navigate("home");
        }, 500);
      } catch (err) {
        showBanner($msg, "error", err.message);
        $submit.prop("disabled", false).find("span").text("Create Account");
      }
    });

    setMode(initialMode);
  }
// Home view with recommendations
  async function renderHomeView($container) {
    const user = loadUser();
    $container.html(
      '<section class="recommendations-section" aria-label="Recommended Movies">' +
        '  <div class="section-header">' +
        '    <h2 class="section-title">Recommended Movies</h2>' +
        '    <span class="header-divider" aria-hidden="true"></span>' +
        '    <button type="button" id="home-refresh-btn" class="btn-secondary btn-compact"' +
        (user && user.id ? "" : " hidden") +
        '><i class="fa-solid fa-rotate" aria-hidden="true"></i> Refresh</button>' +
        "  </div>" +
        '  <div id="home-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '  <div id="home-movie-list" class="movie-list"></div>' +
        "</section>"
    );

    const $list = $("#home-movie-list");
    const $msg = $("#home-message");
    const $refresh = $("#home-refresh-btn");

    if (!user || !user.id) {
      $list.html(
        '<div class="profile-signed-out">' +
          '  <i class="fa-solid fa-masks-theater profile-signed-out-icon" aria-hidden="true"></i>' +
          "  <h2>Personalized Recommendations</h2>" +
          "  <p>Sign in and review movies to unlock recommendations tailored to your favorite crew members and genres, or explore popular films on Browse.</p>" +
          '  <button type="button" id="home-go-signin" class="btn-primary"><span>Sign In</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
          "</div>"
      );
      $("#home-go-signin").on("click", function () {
        navigate("signin");
      });
      return;
    }

    function drawRecommendations(items) {
      $list.empty();
      if (!items || items.length === 0) {
        $list.html(
          '<div class="reviews-empty">' +
            '  <i class="fa-solid fa-clapperboard" aria-hidden="true"></i>' +
            "  <p>No recommendations left right now. Head to Browse or Reviews to rate movies and highlight crew members you like.</p>" +
            '  <button type="button" id="home-go-reviews" class="btn-details">Go to Reviews <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
            "</div>"
        );
        $("#home-go-reviews").on("click", function () {
          navigate("reviews");
        });
        return;
      }

      $.each(items, function (index, movie) {
        if (index > 0) {
          $list.append($("<hr>").addClass("card-divider"));
        }

        const $card = $("<article>").addClass("movie-card");
        const $posterWrap = $("<div>").addClass("movie-poster");
        $posterWrap.append(
          $("<img>")
            .attr("src", movie.backdrop_url || movie.poster_url || placeholderBackdrop(movie.title))
            .attr("alt", movie.title + " movie scene")
            .attr("loading", "lazy")
        );

        const $info = $("<div>").addClass("movie-info");
        $info.append(
          $("<h3>")
            .addClass("movie-title")
            .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
        );

        const $meta = $("<div>").addClass("rec-meta-row");
        $meta.append(
          $("<span>")
            .addClass("rec-score-badge")
            .append($("<i>").addClass("fa-solid fa-award").attr("aria-hidden", "true"))
            .append(" Score " + (movie.score >= 0 ? "+" + movie.score : movie.score))
        );
        if (movie.vote_average !== null) {
          $meta.append(
            $("<span>")
              .addClass("tmdb-score-badge")
              .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
              .append(" TMDB " + movie.vote_average)
          );
        }
        if (movie.genres && movie.genres.length > 0) {
          $meta.append($("<span>").addClass("rec-genres").text(movie.genres.slice(0, 3).join(" • ")));
        }

        $info.append($meta);
        $info.append($("<p>").addClass("movie-reason").text(movie.reason));

        const $actions = $("<div>").addClass("movie-action rec-actions");

        const $detailsBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-details")
          .append("View Details ")
          .append($("<i>").addClass("fa-solid fa-chevron-right").attr("aria-hidden", "true"));
        $detailsBtn.on("click", function () {
          openMovieDetailsModal(movie.tmdb_id);
        });

        const $reviewBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-secondary btn-compact")
          .append($("<i>").addClass("fa-solid fa-pen").attr("aria-hidden", "true"))
          .append(" Review");
        $reviewBtn.on("click", function () {
          pendingReviewMovie = movie;
          navigate("reviews");
        });

        const $dismissBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-dismiss")
          .append($("<i>").addClass("fa-solid fa-xmark").attr("aria-hidden", "true"))
          .append(" Dismiss");
        $dismissBtn.on("click", async function () {
          $dismissBtn.prop("disabled", true);
          hideBanner($msg);
          try {
            const updatedUser = await API.dismissMovie(user.id, movie.tmdb_id);
            saveUser(updatedUser);
            const remaining = items.filter(function (m) {
              return m.tmdb_id !== movie.tmdb_id;
            });
            items.length = 0;
            Array.prototype.push.apply(items, remaining);
            if ($("#home-movie-list").length) {
              drawRecommendations(items);
              announce(movie.title + " dismissed from recommendations.");
            }
          } catch (err) {
            $dismissBtn.prop("disabled", false);
            if ($("#home-message").length) showBanner($msg, "error", err.message);
          }
        });

        $actions.append($detailsBtn, $reviewBtn, $dismissBtn);
        $card.append($posterWrap, $info, $actions);
        $list.append($card);
      });
    }

    async function loadRecommendations() {
      hideBanner($msg);
      $list.html(loadingMarkup("Scoring personalized movie recommendations from TMDB..."));
      $refresh.prop("disabled", true);
      try {
        const recs = await API.getRecommendations(user.id, 10);
        if (!$("#home-movie-list").length) return;
        drawRecommendations(recs);
      } catch (err) {
        if (!$("#home-movie-list").length) return;
        $list.empty();
        showBanner($msg, "error", err.message);
      } finally {
        if ($("#home-refresh-btn").length) $refresh.prop("disabled", false);
      }
    }

    $refresh.on("click", loadRecommendations);
    loadRecommendations();
  }
// Browse view with search, filters, and pagination
  async function renderBrowseView($container) {
    $container.html(
      '<div class="browse-panel">' +
        '  <div id="browse-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '  <section class="browse-controls" aria-label="Movie Discovery Controls">' +
        '    <div class="section-header">' +
        '      <h2 class="section-title">Browse Movies</h2>' +
        '      <span class="header-divider" aria-hidden="true"></span>' +
        '      <div class="feed-filter-tabs" role="tablist" aria-label="Movie Lists">' +
        '        <button type="button" id="browse-tab-popular" class="feed-filter-btn active" role="tab" aria-selected="true">Popular</button>' +
        '        <button type="button" id="browse-tab-top-rated" class="feed-filter-btn" role="tab" aria-selected="false">Top Rated</button>' +
        "      </div>" +
        "    </div>" +
        '    <form id="browse-search-form" class="movie-search-bar" novalidate>' +
        '      <div class="form-group search-input-grow">' +
        '        <label class="form-label" for="browse-search-input">Search Movies by Title</label>' +
        '        <div class="search-autocomplete-wrap">' +
        '          <div class="input-wrapper">' +
        '            <i class="fa-solid fa-magnifying-glass input-icon" aria-hidden="true"></i>' +
        '            <input type="search" id="browse-search-input" class="form-input" placeholder="Start typing for suggestions (e.g. Dune, Inception)..." autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="browse-autocomplete-list">' +
        "          </div>" +
        '          <ul id="browse-autocomplete-list" class="autocomplete-list" role="listbox" aria-label="Movie search suggestions" hidden></ul>' +
        "        </div>" +
        "      </div>" +
        '      <button type="submit" id="browse-search-btn" class="btn-primary search-submit-btn"><span>Search</span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>' +
        '      <button type="button" id="browse-reset-btn" class="btn-secondary">Reset</button>' +
        "    </form>" +
        '    <div class="browse-filters-row">' +
        '      <div class="form-group">' +
        '        <label class="form-label" for="browse-genre-select">Filter by Genre</label>' +
        '        <select id="browse-genre-select" class="form-select"><option value="">All Genres</option></select>' +
        "      </div>" +
        '      <div class="form-group">' +
        '        <label class="form-label" for="browse-sort-select">Sort Results By</label>' +
        '        <select id="browse-sort-select" class="form-select">' +
        '          <option value="popularity.desc">Most Popular</option>' +
        '          <option value="vote_average.desc">Highest Rated</option>' +
        '          <option value="primary_release_date.desc">Newest Releases</option>' +
        '          <option value="title.asc">Title (A–Z)</option>' +
        "        </select>" +
        "      </div>" +
        "    </div>" +
        "  </section>" +
        '  <section aria-label="Movie Results">' +
        '    <p id="browse-summary" class="search-status"></p>' +
        '    <div id="browse-grid" class="browse-grid"></div>' +
        '    <nav id="browse-pagination" class="pagination-bar" aria-label="Pagination" hidden>' +
        '      <button type="button" id="browse-prev-btn" class="btn-secondary"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i> Previous</button>' +
        '      <span id="browse-page-info" class="pagination-info">Page 1</span>' +
        '      <button type="button" id="browse-next-btn" class="btn-secondary">Next <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
        "    </nav>" +
        "  </section>" +
        "</div>"
    );

    const $msg = $("#browse-message");
    const $grid = $("#browse-grid");
    const $summary = $("#browse-summary");
    const $pagination = $("#browse-pagination");
    const $genreSelect = $("#browse-genre-select");
    const $sortSelect = $("#browse-sort-select");
    const $searchInput = $("#browse-search-input");

    const state = {
      category: "popular",
      query: "",
      genreId: "",
      sortBy: "popularity.desc",
      page: 1,
      totalPages: 1,
    };

    function populateGenres(genres) {
      $genreSelect.empty().append($("<option>").val("").text("All Genres"));
      $.each(genres, function (_, g) {
        $genreSelect.append($("<option>").val(String(g.id)).text(g.name));
      });
    }

    async function loadGenres() {
      if (cachedGenres) {
        populateGenres(cachedGenres);
        return;
      }
      try {
        cachedGenres = await API.getGenres();
        if ($("#browse-genre-select").length) {
          populateGenres(cachedGenres);
        }
      } catch (e) {}
    }

    function drawBrowseCards(movies) {
      $grid.empty();
      if (!movies || movies.length === 0) {
        $grid.html(
          '<div class="reviews-empty" style="grid-column: 1 / -1;">' +
            '<i class="fa-solid fa-film" aria-hidden="true"></i>' +
            "<p>No movies found matching your filters. Try adjusting your search or genre.</p>" +
            "</div>"
        );
        return;
      }

      $.each(movies, function (_, movie) {
        const $card = $("<article>").addClass("browse-card");
        $card.append(
          $("<img>")
            .addClass("browse-card-poster")
            .attr("src", movie.poster_url || placeholderPoster(movie.title))
            .attr("alt", movie.title + " movie poster")
            .attr("loading", "lazy")
        );

        const $body = $("<div>").addClass("browse-card-body");
        $body.append(
          $("<h3>")
            .addClass("browse-card-title")
            .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
        );

        const $meta = $("<div>").addClass("browse-card-meta");
        $meta.append($("<span>").text(movie.genres && movie.genres.length ? movie.genres.slice(0, 2).join(", ") : "Movie"));
        if (movie.vote_average !== null) {
          $meta.append(
            $("<span>")
              .addClass("tmdb-score-badge")
              .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
              .append(" " + movie.vote_average)
          );
        }
        $body.append($meta);
        $body.append($("<p>").addClass("browse-card-overview").text(movie.overview || "No overview available."));

        const $actions = $("<div>").addClass("browse-card-actions");

        const $detailsBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-details btn-compact")
          .text("Details");
        $detailsBtn.on("click", function () {
          openMovieDetailsModal(movie.tmdb_id, function () {
            drawBrowseCards(movies);
          });
        });

        const saved = isMovieInWatchlist(movie.tmdb_id);
        const $watchBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-secondary btn-compact" + (saved ? " btn-saved" : ""))
          .attr("aria-pressed", String(saved));

        function paintWatchBtn(isSaved) {
          $watchBtn
            .toggleClass("btn-saved", isSaved)
            .attr("aria-pressed", String(isSaved))
            .empty()
            .append($("<i>").addClass(isSaved ? "fa-solid fa-bookmark" : "fa-regular fa-bookmark").attr("aria-hidden", "true"))
            .append(isSaved ? " Saved" : " Watchlist");
        }
        paintWatchBtn(saved);

        $watchBtn.on("click", async function () {
          $watchBtn.prop("disabled", true);
          try {
            const nowSaved = await toggleWatchlistMovie(movie);
            paintWatchBtn(nowSaved);
            announce(nowSaved ? movie.title + " saved to watchlist." : movie.title + " removed from watchlist.");
          } catch (err) {
            showBanner($msg, "error", err.message);
          } finally {
            $watchBtn.prop("disabled", false);
          }
        });

        $actions.append($detailsBtn, $watchBtn);
        $body.append($actions);
        $card.append($body);
        $grid.append($card);
      });
    }

    async function fetchBrowseResults() {
      hideBanner($msg);
      $pagination.prop("hidden", true);
      $grid.html('<div style="grid-column: 1 / -1;">' + loadingMarkup("Loading movies from TMDB...") + "</div>");

      try {
        let data;
        if (state.query) {
          data = await API.searchMovies(state.query, state.page);
        } else {
          data = await API.browseMovies({
            category: state.category,
            genre_id: state.genreId || null,
            sort_by: state.sortBy,
            page: state.page,
          });
        }
        if (!$("#browse-grid").length) return;

        state.page = data.page;
        state.totalPages = Math.max(1, data.total_pages);

        const label = state.query
          ? 'Search results for "' + state.query + '"'
          : state.genreId
            ? $("#browse-genre-select option:selected").text() + " movies"
            : state.category === "top_rated"
              ? "Top Rated movies"
              : "Popular movies";
        $summary.text(label + " — Page " + state.page + " of " + state.totalPages + " (" + data.total_results + " total)");

        drawBrowseCards(data.results || []);

        $("#browse-page-info").text("Page " + state.page + " of " + state.totalPages);
        $("#browse-prev-btn").prop("disabled", state.page <= 1);
        $("#browse-next-btn").prop("disabled", state.page >= state.totalPages);
        $pagination.prop("hidden", (data.results || []).length === 0);
      } catch (err) {
        if (!$("#browse-grid").length) return;
        $grid.empty();
        $summary.text("");
        showBanner($msg, "error", err.message);
      }
    }

    $("#browse-tab-popular").on("click", function () {
      state.category = "popular";
      state.query = "";
      state.sortBy = "popularity.desc";
      state.page = 1;
      $searchInput.val("");
      $sortSelect.val("popularity.desc");
      $("#browse-tab-popular").addClass("active").attr("aria-selected", "true");
      $("#browse-tab-top-rated").removeClass("active").attr("aria-selected", "false");
      fetchBrowseResults();
    });

    $("#browse-tab-top-rated").on("click", function () {
      state.category = "top_rated";
      state.query = "";
      state.sortBy = "vote_average.desc";
      state.page = 1;
      $searchInput.val("");
      $sortSelect.val("vote_average.desc");
      $("#browse-tab-top-rated").addClass("active").attr("aria-selected", "true");
      $("#browse-tab-popular").removeClass("active").attr("aria-selected", "false");
      fetchBrowseResults();
    });

    $("#browse-search-form").on("submit", function (e) {
      e.preventDefault();
      $("#browse-autocomplete-list").prop("hidden", true);
      state.query = $.trim($searchInput.val());
      state.page = 1;
      fetchBrowseResults();
    });

    $("#browse-reset-btn").on("click", function () {
      state.category = "popular";
      state.query = "";
      state.genreId = "";
      state.sortBy = "popularity.desc";
      state.page = 1;
      $searchInput.val("");
      $genreSelect.val("");
      $sortSelect.val("popularity.desc");
      $("#browse-tab-popular").addClass("active").attr("aria-selected", "true");
      $("#browse-tab-top-rated").removeClass("active").attr("aria-selected", "false");
      fetchBrowseResults();
    });

    $genreSelect.on("change", function () {
      state.genreId = $genreSelect.val();
      state.query = "";
      $searchInput.val("");
      state.page = 1;
      fetchBrowseResults();
    });

    $sortSelect.on("change", function () {
      state.sortBy = $sortSelect.val();
      state.query = "";
      $searchInput.val("");
      state.page = 1;
      fetchBrowseResults();
    });

    $("#browse-prev-btn").on("click", function () {
      if (state.page > 1) {
        state.page -= 1;
        fetchBrowseResults();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    $("#browse-next-btn").on("click", function () {
      if (state.page < state.totalPages) {
        state.page += 1;
        fetchBrowseResults();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    setupAutocomplete($searchInput, $("#browse-autocomplete-list"), function (movie) {
      openMovieDetailsModal(movie.tmdb_id, function () {
        fetchBrowseResults();
      });
    });

    loadGenres();
    fetchBrowseResults();
  }
// Watchlist view for saved movies
  async function renderWatchlistView($container) {
    $container.html(
      '<div class="watchlist-panel">' +
        '  <div class="section-header">' +
        '    <h2 class="section-title">My Watchlist</h2>' +
        '    <span class="header-divider" aria-hidden="true"></span>' +
        '    <span id="watchlist-count-badge" class="rec-score-badge">0 Saved</span>' +
        "  </div>" +
        '  <div id="watchlist-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '  <div id="watchlist-grid" class="browse-grid"></div>' +
        "</div>"
    );

    const $grid = $("#watchlist-grid");
    const $msg = $("#watchlist-message");
    const $badge = $("#watchlist-count-badge");
    const user = loadUser();

    function drawWatchlist(items) {
      $badge.text(items.length + " Saved");
      $grid.empty();
      if (!items || items.length === 0) {
        $grid.html(
          '<div class="reviews-empty" style="grid-column: 1 / -1;">' +
            '<i class="fa-solid fa-bookmark" aria-hidden="true"></i>' +
            "<p>Your watchlist is empty. Browse movies and click Watchlist to save films for later.</p>" +
            '<button type="button" id="watchlist-go-browse" class="btn-details">Browse Movies <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
            "</div>"
        );
        $("#watchlist-go-browse").on("click", function () {
          navigate("browse");
        });
        return;
      }

      $.each(items, function (_, movie) {
        const $card = $("<article>").addClass("browse-card");
        $card.append(
          $("<img>")
            .addClass("browse-card-poster")
            .attr("src", movie.poster_url || placeholderPoster(movie.title))
            .attr("alt", movie.title + " movie poster")
            .attr("loading", "lazy")
        );

        const $body = $("<div>").addClass("browse-card-body");
        $body.append(
          $("<h3>")
            .addClass("browse-card-title")
            .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
        );

        const $meta = $("<div>").addClass("browse-card-meta");
        $meta.append($("<span>").text(movie.genres && movie.genres.length ? movie.genres.slice(0, 2).join(", ") : "Saved Movie"));
        if (movie.vote_average !== null && movie.vote_average !== undefined) {
          $meta.append(
            $("<span>")
              .addClass("tmdb-score-badge")
              .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
              .append(" " + movie.vote_average)
          );
        }
        $body.append($meta);

        const $actions = $("<div>").addClass("browse-card-actions");

        const $detailsBtn = $("<button>").attr("type", "button").addClass("btn-details btn-compact").text("Details");
        $detailsBtn.on("click", function () {
          openMovieDetailsModal(movie.tmdb_id, function () {
            drawWatchlist(getWatchlistItems());
          });
        });

        const $removeBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-dismiss")
          .append($("<i>").addClass("fa-solid fa-trash").attr("aria-hidden", "true"))
          .append(" Remove");
        $removeBtn.on("click", async function () {
          $removeBtn.prop("disabled", true);
          hideBanner($msg);
          try {
            await toggleWatchlistMovie(movie);
            drawWatchlist(getWatchlistItems());
            showBanner($msg, "success", 'Removed "' + movie.title + '" from your watchlist.');
          } catch (err) {
            $removeBtn.prop("disabled", false);
            showBanner($msg, "error", err.message);
          }
        });

        $actions.append($detailsBtn, $removeBtn);
        $body.append($actions);
        $card.append($body);
        $grid.append($card);
      });
    }

    if (user && user.id) {
      $grid.html('<div style="grid-column: 1 / -1;">' + loadingMarkup("Loading your saved watchlist...") + "</div>");
      try {
        const list = await API.getWatchlist(user.id);
        if (!$("#watchlist-grid").length) return;
        user.watchlist = list;
        saveUser(user);
        drawWatchlist(list);
      } catch (err) {
        if (!$("#watchlist-grid").length) return;
        drawWatchlist(getWatchlistItems());
        showBanner($msg, "error", "Showing cached watchlist — " + err.message);
      }
    } else {
      drawWatchlist(getWatchlistItems());
    }
  }
// Profile view with user details and profile picture management
  async function renderProfileView($container) {
    $container.html(
      '<div class="profile-panel">' +
        '  <div id="profile-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '  <section id="profile-signed-out" class="profile-signed-out" hidden>' +
        '    <i class="fa-solid fa-ticket profile-signed-out-icon" aria-hidden="true"></i>' +
        "    <h2>Sign In to View Your Profile</h2>" +
        "    <p>Sign in to customize your profile picture, view your personal details, and track your movie review stats.</p>" +
        '    <button type="button" id="profile-go-signin" class="btn-primary"><span>Go to Sign In</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
        "  </section>" +
        '  <div id="profile-content" class="profile-content" hidden>' +
        '    <section class="profile-hero" aria-label="Profile Overview">' +
        '      <div class="profile-identity">' +
        '        <div class="avatar-column">' +
        '          <div class="avatar-frame">' +
        '            <img id="profile-avatar-img" class="avatar-image" src="" alt="User profile picture" hidden>' +
        '            <span id="profile-avatar-initials" class="avatar-initials">--</span>' +
        '            <button type="button" id="avatar-upload-trigger" class="avatar-upload-btn"><i class="fa-solid fa-camera" aria-hidden="true"></i> Photo</button>' +
        '            <input type="file" id="avatar-file-input" aria-label="Upload profile picture" accept="image/png,image/jpeg,image/webp,image/gif" hidden>' +
        "          </div>" +
        '          <button type="button" id="avatar-remove-btn" class="avatar-remove-btn" hidden>Remove photo</button>' +
        "        </div>" +
        '        <div class="profile-name-block">' +
        '          <h2 id="profile-full-name" class="profile-full-name">Loading...</h2>' +
        '          <span id="profile-handle" class="profile-handle">@username</span>' +
        '          <span id="profile-member-since" class="profile-member-since"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i><span>Member since —</span></span>' +
        "        </div>" +
        "      </div>" +
        '      <div class="profile-actions">' +
        '        <button type="button" id="btn-edit-profile" class="btn-details"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Edit Profile</button>' +
        '        <button type="button" id="btn-sign-out" class="btn-secondary"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Sign Out</button>' +
        "      </div>" +
        "    </section>" +
        '    <section class="profile-info-section" aria-label="Account Information">' +
        '      <div class="section-header"><h2 class="section-title">Account Information</h2><span class="header-divider" aria-hidden="true"></span></div>' +
        '      <div id="profile-info-grid" class="info-grid">' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-user" aria-hidden="true"></i> First Name</span><span id="info-first-name" class="info-value">—</span></div>' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-user" aria-hidden="true"></i> Last Name</span><span id="info-last-name" class="info-value">—</span></div>' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-at" aria-hidden="true"></i> Username</span><span id="info-username" class="info-value">—</span></div>' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-envelope" aria-hidden="true"></i> Email</span><span id="info-email" class="info-value">—</span></div>' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-cake-candles" aria-hidden="true"></i> Birthday</span><span id="info-birthday" class="info-value">—</span></div>' +
        '        <div class="info-item"><span class="info-label"><i class="fa-solid fa-clock" aria-hidden="true"></i> Account Created</span><span id="info-created-at" class="info-value">—</span></div>' +
        "      </div>" +
        '      <form id="profile-edit-form" class="profile-edit-form" hidden>' +
        '        <div class="form-row">' +
        '          <div class="form-group"><label class="form-label" for="edit-first-name">First Name</label><div class="input-wrapper"><i class="fa-solid fa-id-card input-icon" aria-hidden="true"></i><input type="text" id="edit-first-name" class="form-input" required></div></div>' +
        '          <div class="form-group"><label class="form-label" for="edit-last-name">Last Name</label><div class="input-wrapper"><i class="fa-solid fa-id-card input-icon" aria-hidden="true"></i><input type="text" id="edit-last-name" class="form-input" required></div></div>' +
        "        </div>" +
        '        <div class="form-group"><label class="form-label" for="edit-birthday">Birthday</label><div class="input-wrapper"><i class="fa-solid fa-cake-candles input-icon" aria-hidden="true"></i><input type="date" id="edit-birthday" class="form-input" required></div></div>' +
        '        <div class="form-group"><label class="form-label" for="edit-favorite-genres">Favorite Genres</label><div class="input-wrapper"><i class="fa-solid fa-film input-icon" aria-hidden="true"></i><input type="text" id="edit-favorite-genres" class="form-input" placeholder="Science Fiction, Thriller, Drama"></div></div>' +
        '        <div class="form-group"><label class="form-label" for="edit-disliked-genres">Disliked Genres</label><div class="input-wrapper"><i class="fa-solid fa-ban input-icon" aria-hidden="true"></i><input type="text" id="edit-disliked-genres" class="form-input" placeholder="Horror, Romance"></div></div>' +
        '        <div class="form-group"><label class="form-label" for="edit-favorite-crew">Favorite Crew Members</label><div class="input-wrapper"><i class="fa-solid fa-clapperboard input-icon" aria-hidden="true"></i><input type="text" id="edit-favorite-crew" class="form-input" placeholder="Denis Villeneuve, Hans Zimmer, Roger Deakins"></div></div>' +
        '        <div class="profile-edit-actions"><button type="button" id="btn-cancel-edit" class="btn-secondary">Cancel</button><button type="submit" id="btn-save-profile" class="btn-primary"><span>Save Changes</span><i class="fa-solid fa-check" aria-hidden="true"></i></button></div>' +
        "      </form>" +
        "    </section>" +
        '    <section class="profile-stats-section" aria-label="Reviewer Stats">' +
        '      <div class="section-header"><h2 class="section-title">Your Curtain Call Stats</h2><span class="header-divider" aria-hidden="true"></span></div>' +
        '      <div class="stats-layout">' +
        '        <article class="stat-counter-card">' +
        '          <i class="fa-solid fa-star stat-counter-icon" aria-hidden="true"></i>' +
        '          <span id="stat-movies-reviewed" class="stat-counter-number">0</span>' +
        '          <span class="stat-counter-label">Movies Reviewed</span>' +
        '          <span id="stat-average-rating" class="stat-counter-sub">No movies reviewed yet</span>' +
        '          <span id="stat-watchlist-count" class="stat-counter-sub">0 in watchlist</span>' +
        "        </article>" +
        '        <div class="stat-lists-column">' +
        '          <article class="stat-list-card"><h3 class="stat-list-title"><i class="fa-solid fa-film" aria-hidden="true"></i> Favorite Genres</h3><div id="stat-favorite-genres" class="tag-list"></div></article>' +
        '          <article class="stat-list-card"><h3 class="stat-list-title"><i class="fa-solid fa-ban" aria-hidden="true"></i> Disliked Genres</h3><div id="stat-disliked-genres" class="tag-list"></div></article>' +
        '          <article class="stat-list-card"><h3 class="stat-list-title"><i class="fa-solid fa-clapperboard" aria-hidden="true"></i> Favorite Crew Members</h3><div id="stat-favorite-crew" class="tag-list"></div></article>' +
        "        </div>" +
        "      </div>" +
        "    </section>" +
        "  </div>" +
        "</div>"
    );

    const $msg = $("#profile-message");
    const $signedOut = $("#profile-signed-out");
    const $content = $("#profile-content");
    let currentUser = null;

    $("#profile-go-signin").on("click", function () {
      navigate("signin");
    });

    function fillUser(user) {
      currentUser = user;
      const fullName = $.trim((user.first_name || "") + " " + (user.last_name || "")) || user.username;
      $("#profile-full-name").text(fullName);
      $("#profile-handle").text("@" + user.username);
      $("#profile-member-since span").text("Member since " + formatTimestamp(user.created_at, "long"));

      const initials = (((user.first_name || "")[0] || "") + ((user.last_name || "")[0] || "")).toUpperCase() || "?";
      $("#profile-avatar-initials").text(initials);
      if (user.avatar_url) {
        $("#profile-avatar-img").attr("src", user.avatar_url).attr("alt", fullName + " profile picture").prop("hidden", false);
        $("#profile-avatar-initials").prop("hidden", true);
        $("#avatar-remove-btn").prop("hidden", false);
      } else {
        $("#profile-avatar-img").attr("src", "").prop("hidden", true);
        $("#profile-avatar-initials").prop("hidden", false);
        $("#avatar-remove-btn").prop("hidden", true);
      }

      $("#info-first-name").text(user.first_name || "—");
      $("#info-last-name").text(user.last_name || "—");
      $("#info-username").text(user.username || "—");
      $("#info-email").text(user.email || "—");
      $("#info-birthday").text(formatDateOnly(user.birthday));
      $("#info-created-at").text(formatTimestamp(user.created_at, "long"));

      renderTags($("#stat-favorite-genres"), user.favorite_genres || [], "fa-solid fa-tag", "No favorite genres added yet.");
      renderTags($("#stat-disliked-genres"), user.disliked_genres || [], "fa-solid fa-ban", "No disliked genres set.");
      renderTags($("#stat-favorite-crew"), user.favorite_crew || [], "fa-solid fa-user-tie", "No favorite crew members added yet.");
    }

    function fillStats(stats) {
      const count = typeof stats.movies_reviewed === "number" ? stats.movies_reviewed : 0;
      $("#stat-movies-reviewed").text(String(count));
      $("#stat-average-rating").text(
        count > 0 && stats.average_rating !== null
          ? "Average rating: " + stats.average_rating + " / 10"
          : count > 0
            ? count + " review" + (count === 1 ? "" : "s") + " logged"
            : "No movies reviewed yet"
      );
      $("#stat-watchlist-count").text((stats.watchlist_count || 0) + " in watchlist");
      renderTags($("#stat-favorite-genres"), stats.favorite_genres || [], "fa-solid fa-tag", "No favorite genres added yet.");
      renderTags($("#stat-disliked-genres"), stats.disliked_genres || [], "fa-solid fa-ban", "No disliked genres set.");
      renderTags($("#stat-favorite-crew"), stats.favorite_crew || [], "fa-solid fa-user-tie", "No favorite crew members added yet.");
    }

    $("#avatar-upload-trigger").on("click", function () {
      $("#avatar-file-input").trigger("click");
    });

    $("#avatar-file-input").on("change", async function () {
      const file = this.files && this.files[0];
      this.value = "";
      if (!file || !currentUser) return;
      hideBanner($msg);
      try {
        const dataUrl = await resizeImageToDataUrl(file, 256);
        const updated = await API.updateUser(currentUser.id, { avatar_url: dataUrl });
        saveUser(updated);
        fillUser(updated);
        showBanner($msg, "success", "Profile picture updated.");
      } catch (err) {
        showBanner($msg, "error", err.message);
      }
    });

    $("#avatar-remove-btn").on("click", async function () {
      if (!currentUser) return;
      hideBanner($msg);
      try {
        const updated = await API.updateUser(currentUser.id, { avatar_url: null });
        saveUser(updated);
        fillUser(updated);
        showBanner($msg, "success", "Profile picture removed.");
      } catch (err) {
        showBanner($msg, "error", err.message);
      }
    });

    $("#btn-edit-profile").on("click", function () {
      if (!currentUser) return;
      hideBanner($msg);
      $("#edit-first-name").val(currentUser.first_name || "");
      $("#edit-last-name").val(currentUser.last_name || "");
      $("#edit-birthday")
        .val(currentUser.birthday ? String(currentUser.birthday).split("T")[0] : "")
        .attr("max", new Date().toISOString().split("T")[0]);
      $("#edit-favorite-genres").val((currentUser.favorite_genres || []).join(", "));
      $("#edit-disliked-genres").val((currentUser.disliked_genres || []).join(", "));
      $("#edit-favorite-crew").val((currentUser.favorite_crew || []).join(", "));
      $("#profile-info-grid").prop("hidden", true);
      $("#profile-edit-form").prop("hidden", false);
      $("#btn-edit-profile").prop("hidden", true);
    });

    $("#btn-cancel-edit").on("click", function () {
      $("#profile-edit-form").prop("hidden", true);
      $("#profile-info-grid").prop("hidden", false);
      $("#btn-edit-profile").prop("hidden", false);
    });

    $("#profile-edit-form").on("submit", async function (e) {
      e.preventDefault();
      if (!currentUser) return;
      hideBanner($msg);
      const firstName = $.trim($("#edit-first-name").val());
      const lastName = $.trim($("#edit-last-name").val());
      const birthday = $("#edit-birthday").val();
      const splitComma = function (val) {
        return val
          .split(",")
          .map(function (s) {
            return $.trim(s);
          })
          .filter(Boolean);
      };

      if (!firstName || !lastName || !birthday) {
        showBanner($msg, "error", "First name, last name, and birthday are required.");
        return;
      }

      const $save = $("#btn-save-profile");
      $save.prop("disabled", true).find("span").text("Saving...");
      try {
        const updated = await API.updateUser(currentUser.id, {
          first_name: firstName,
          last_name: lastName,
          birthday: birthday,
          favorite_genres: splitComma($("#edit-favorite-genres").val()),
          disliked_genres: splitComma($("#edit-disliked-genres").val()),
          favorite_crew: splitComma($("#edit-favorite-crew").val()),
        });
        saveUser(updated);
        fillUser(updated);
        $("#profile-edit-form").prop("hidden", true);
        $("#profile-info-grid").prop("hidden", false);
        $("#btn-edit-profile").prop("hidden", false);
        showBanner($msg, "success", "Profile changes saved.");
      } catch (err) {
        showBanner($msg, "error", err.message);
      } finally {
        $save.prop("disabled", false).find("span").text("Save Changes");
      }
    });

    $("#btn-sign-out").on("click", function () {
      saveUser(null);
      navigate("signin");
    });

    const stored = loadUser();
    if (!stored || !stored.id) {
      $signedOut.prop("hidden", false);
      $content.prop("hidden", true);
      return;
    }

    $signedOut.prop("hidden", true);
    $content.prop("hidden", false);
    fillUser(stored);

    try {
      const results = await Promise.all([API.getUser(stored.id), API.getUserStats(stored.id)]);
      if (!$("#profile-content").length) return;
      saveUser(results[0]);
      fillUser(results[0]);
      fillStats(results[1]);
    } catch (err) {
      if (!$("#profile-content").length) return;
      if (err && err.status === 404) {
        saveUser(null);
        $signedOut.prop("hidden", false);
        $content.prop("hidden", true);
        return;
      }
      showBanner($msg, "error", "Showing cached profile — " + err.message);
    }
  }
// Reviews view for searching movies and writing reviews
  async function renderReviewsView($container) {
    $container.html(
      '<div class="reviews-panel">' +
        '  <div id="reviews-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '  <section class="reviews-search-section" aria-label="Search Movies to Review">' +
        '    <div class="section-header"><h2 class="section-title">Find a Movie to Review</h2><span class="header-divider" aria-hidden="true"></span></div>' +
        '    <form id="movie-search-form" class="movie-search-bar" novalidate>' +
        '      <div class="form-group search-input-grow">' +
        '        <label class="form-label" for="movie-search-input">Movie Title</label>' +
        '        <div class="search-autocomplete-wrap">' +
        '          <div class="input-wrapper">' +
        '            <i class="fa-solid fa-magnifying-glass input-icon" aria-hidden="true"></i>' +
        '            <input type="search" id="movie-search-input" class="form-input" placeholder="Search The Movie Database (e.g. Dune, Star Wars, Oppenheimer)..." autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="reviews-autocomplete-list" required>' +
        "          </div>" +
        '          <ul id="reviews-autocomplete-list" class="autocomplete-list" role="listbox" aria-label="Movie search suggestions" hidden></ul>' +
        "        </div>" +
        "      </div>" +
        '      <button type="submit" id="movie-search-btn" class="btn-primary search-submit-btn"><span>Search</span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>' +
        "    </form>" +
        '    <div id="movie-search-status" class="search-status" hidden></div>' +
        '    <div id="movie-search-results" class="search-results-grid" hidden></div>' +
        "  </section>" +
        '  <section id="review-composer-section" class="review-composer-section" aria-label="Write a Review" hidden>' +
        '    <div class="section-header"><h2 class="section-title">Write Your Review</h2><span class="header-divider" aria-hidden="true"></span></div>' +
        '    <div id="selected-movie-banner" class="selected-movie-banner"></div>' +
        '    <div id="composer-signin-prompt" class="composer-signin-prompt" hidden><i class="fa-solid fa-lock" aria-hidden="true"></i><span>Sign in to publish your review to Curtain Call.</span><button type="button" id="composer-go-signin" class="btn-details">Sign In <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button></div>' +
        '    <form id="review-form" class="review-form" novalidate>' +
        '      <div class="form-group">' +
        '        <div class="rating-header"><label class="form-label" for="review-rating">Your Rating</label><span id="review-rating-value" class="rating-readout">8.0 / 10</span></div>' +
        '        <input type="range" id="review-rating" class="rating-slider" min="0.5" max="10" step="0.5" value="8">' +
        '        <div class="rating-scale"><span>0.5</span><span>5.0</span><span>10.0</span></div>' +
        "      </div>" +
        '      <div class="form-group"><span class="form-label">Standout Departments</span><div id="composer-departments" class="chip-selector" role="group" aria-label="Standout Departments"></div></div>' +
        '      <div id="composer-crew-group" class="form-group" hidden><span class="form-label">Standout Crew Members (from TMDB)</span><div id="composer-crew" class="chip-selector" role="group" aria-label="Standout Crew Members"></div></div>' +
        '      <div class="form-group"><label class="form-label" for="review-comment">Review Notes</label><textarea id="review-comment" class="form-textarea" rows="4" maxlength="4000" placeholder="What stood out about the craft, visuals, sound, or performances?"></textarea></div>' +
        '      <div id="composer-message" class="auth-message" role="alert" aria-live="polite" hidden></div>' +
        '      <div class="profile-edit-actions"><button type="button" id="btn-cancel-review" class="btn-secondary">Change Movie</button><button type="submit" id="btn-submit-review" class="btn-primary"><span>Publish Review</span><i class="fa-solid fa-feather-pointed" aria-hidden="true"></i></button></div>' +
        "    </form>" +
        "  </section>" +
        '  <section class="reviews-feed-section" aria-label="Published Reviews">' +
        '    <div class="section-header">' +
        '      <h2 class="section-title">Reviews</h2>' +
        '      <span class="header-divider" aria-hidden="true"></span>' +
        '      <div class="feed-filter-tabs" role="tablist" aria-label="Filter Reviews">' +
        '        <button type="button" id="filter-all-reviews" class="feed-filter-btn active" role="tab" aria-selected="true">All Reviews</button>' +
        '        <button type="button" id="filter-my-reviews" class="feed-filter-btn" role="tab" aria-selected="false">My Reviews</button>' +
        "      </div>" +
        "    </div>" +
        '    <div id="reviews-list" class="reviews-list"></div>' +
        "  </section>" +
        "</div>"
    );

    const $topMsg = $("#reviews-message");
    const $composerMsg = $("#composer-message");
    const currentUser = loadUser();

    let selectedMovie = null;
    let selectedDepts = new Set();
    let selectedCrewMap = new Map();
    let activeFilter = "all";

    function clearMessages() {
      hideBanner($topMsg);
      hideBanner($composerMsg);
    }

    $("#composer-go-signin").on("click", function () {
      navigate("signin");
    });

    function drawSelectedBanner(movie) {
      const $banner = $("#selected-movie-banner").empty();
      $banner.append(
        $("<img>")
          .addClass("selected-movie-poster")
          .attr("src", movie.poster_url || placeholderPoster(movie.title))
          .attr("alt", movie.title + " movie poster")
      );
      const $details = $("<div>").addClass("selected-movie-details");
      $details.append(
        $("<h3>")
          .addClass("selected-movie-title")
          .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
      );
      const $meta = $("<div>").addClass("selected-movie-meta");
      if (movie.genres && movie.genres.length) {
        $meta.append($("<span>").text(movie.genres.join(" • ")));
      }
      if (movie.runtime) {
        $meta.append($("<span>").text(movie.runtime + " min"));
      }
      if (movie.vote_average !== null && movie.vote_average !== undefined) {
        $meta.append(
          $("<span>")
            .addClass("tmdb-score-badge")
            .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
            .append(" TMDB " + movie.vote_average)
        );
      }
      $details.append($meta);
      $details.append($("<p>").addClass("selected-movie-overview").text(movie.overview || "No synopsis available."));
      $banner.append($details);
    }

    async function selectMovie(movie) {
      clearMessages();
      selectedDepts = new Set();
      selectedCrewMap = new Map();
      $("#review-rating").val("8");
      $("#review-rating-value").text("8.0 / 10");
      $("#review-comment").val("");

      selectedMovie = $.extend({ genres: [], crew: [] }, movie);
      drawSelectedBanner(selectedMovie);

      const $deptWrap = $("#composer-departments").empty();
      $.each(DEPARTMENTS, function (_, dept) {
        const $btn = $("<button>").attr("type", "button").addClass("select-chip").attr("aria-pressed", "false").text(dept);
        $btn.on("click", function () {
          if (selectedDepts.has(dept)) {
            selectedDepts.delete(dept);
            $btn.removeClass("selected").attr("aria-pressed", "false");
          } else {
            selectedDepts.add(dept);
            $btn.addClass("selected").attr("aria-pressed", "true");
          }
        });
        $deptWrap.append($btn);
      });

      $("#composer-crew-group").prop("hidden", true);
      const signedIn = Boolean(currentUser && currentUser.id);
      $("#composer-signin-prompt").prop("hidden", signedIn);
      $("#review-form").prop("hidden", !signedIn);
      $("#review-composer-section").prop("hidden", false);
      $("#review-composer-section")[0].scrollIntoView({ behavior: "smooth", block: "nearest" });

      try {
        const full = await API.getMovieDetails(movie.tmdb_id);
        if (!$("#reviews-list").length || !selectedMovie || selectedMovie.tmdb_id !== movie.tmdb_id) return;
        selectedMovie = full;
        drawSelectedBanner(full);
        if (full.crew && full.crew.length) {
          const $crewWrap = $("#composer-crew").empty();
          $.each(full.crew, function (_, member) {
            const label = member.job ? member.name + " (" + member.job + ")" : member.name;
            const $btn = $("<button>").attr("type", "button").addClass("select-chip").attr("aria-pressed", "false").text(label);
            $btn.on("click", function () {
              if (selectedCrewMap.has(member.id)) {
                selectedCrewMap.delete(member.id);
                $btn.removeClass("selected").attr("aria-pressed", "false");
              } else {
                selectedCrewMap.set(member.id, member.name);
                $btn.addClass("selected").attr("aria-pressed", "true");
              }
            });
            $crewWrap.append($btn);
          });
          $("#composer-crew-group").prop("hidden", false);
        }
      } catch (e) {}
    }

    function drawSearchResults(movies) {
      const $results = $("#movie-search-results").empty();
      const $status = $("#movie-search-status");
      if (!movies || movies.length === 0) {
        $results.prop("hidden", true);
        $status.text("No movies matched your search. Try another title.").prop("hidden", false);
        return;
      }
      $status
        .text("Showing " + movies.length + " result" + (movies.length === 1 ? "" : "s") + " from TMDB:")
        .prop("hidden", false);
      $results.prop("hidden", false);

      $.each(movies.slice(0, 12), function (_, movie) {
        const $card = $("<article>").addClass("search-result-card");
        $card.append(
          $("<img>")
            .addClass("search-result-poster")
            .attr("src", movie.poster_url || placeholderPoster(movie.title))
            .attr("alt", movie.title + " movie poster")
            .attr("loading", "lazy")
        );

        const $body = $("<div>").addClass("search-result-body");
        $body.append(
          $("<h3>")
            .addClass("search-result-title")
            .text(movie.release_year ? movie.title + " (" + movie.release_year + ")" : movie.title)
        );
        $body.append($("<p>").addClass("search-result-overview").text(movie.overview || "No description available."));

        const $footer = $("<div>").addClass("search-result-footer");
        if (movie.vote_average !== null && movie.vote_average !== undefined) {
          $footer.append(
            $("<span>")
              .addClass("tmdb-score-badge")
              .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
              .append(" " + movie.vote_average)
          );
        }

        const $btnGroup = $("<div>").css({ display: "flex", gap: "6px" });
        const $detailsBtn = $("<button>").attr("type", "button").addClass("btn-secondary btn-compact").text("Details");
        $detailsBtn.on("click", function () {
          openMovieDetailsModal(movie.tmdb_id);
        });
        const $reviewBtn = $("<button>")
          .attr("type", "button")
          .addClass("btn-details btn-compact")
          .append("Review ")
          .append($("<i>").addClass("fa-solid fa-pen").attr("aria-hidden", "true"));
        $reviewBtn.on("click", function () {
          selectMovie(movie);
        });
        $btnGroup.append($detailsBtn, $reviewBtn);
        $footer.append($btnGroup);

        $body.append($footer);
        $card.append($body);
        $results.append($card);
      });
    }

    async function loadReviews() {
      const $list = $("#reviews-list");
      $list.html(loadingMarkup("Loading published reviews..."));
      try {
        const params = activeFilter === "mine" && currentUser && currentUser.id ? { userId: currentUser.id } : {};
        const reviews = await API.listReviews(params);
        if (!$("#reviews-list").length) return;
        $list.empty();
        if (!reviews || reviews.length === 0) {
          $list.html(
            '<div class="reviews-empty"><i class="fa-solid fa-film" aria-hidden="true"></i><p>' +
              (activeFilter === "mine"
                ? "You have not published any reviews yet. Search for a movie above to add your first review."
                : "No reviews have been published yet. Search for a movie above to be the first.") +
              "</p></div>"
          );
          return;
        }

        $.each(reviews, function (_, rev) {
          const $card = $("<article>").addClass("review-card");
          $card.append(
            $("<img>")
              .addClass("review-card-poster")
              .attr("src", rev.poster_url || placeholderPoster(rev.movie_title))
              .attr("alt", rev.movie_title + " movie poster")
              .attr("loading", "lazy")
          );

          const $body = $("<div>").addClass("review-card-body");
          const $topRow = $("<div>").addClass("review-card-top");

          const $titleWrap = $("<div>");
          $titleWrap.append(
            $("<h3>")
              .addClass("review-card-title")
              .text(rev.release_year ? rev.movie_title + " (" + rev.release_year + ")" : rev.movie_title)
          );
          $titleWrap.append(
            $("<span>")
              .addClass("review-card-byline")
              .text("Reviewed by @" + rev.username + (rev.created_at ? " • " + formatTimestamp(rev.created_at, "short") : ""))
          );

          const $badges = $("<div>").addClass("review-card-badges");
          $badges.append(
            $("<span>")
              .addClass("review-rating-badge")
              .append($("<i>").addClass("fa-solid fa-star").attr("aria-hidden", "true"))
              .append(" " + Number(rev.rating).toFixed(1) + " / 10")
          );

          if (currentUser && currentUser.id === rev.user_id) {
            const $delBtn = $("<button>")
              .attr("type", "button")
              .addClass("btn-icon-delete")
              .attr("aria-label", "Delete review for " + rev.movie_title)
              .append($("<i>").addClass("fa-solid fa-trash").attr("aria-hidden", "true"));
            $delBtn.on("click", async function () {
              clearMessages();
              try {
                await API.deleteReview(rev.id);
                showBanner($topMsg, "success", "Deleted review for " + rev.movie_title + ".");
                loadReviews();
              } catch (err) {
                showBanner($topMsg, "error", err.message);
              }
            });
            $badges.append($delBtn);
          }

          $topRow.append($titleWrap, $badges);
          $body.append($topRow);

          if (rev.comment) {
            $body.append($("<p>").addClass("review-card-comment").text(rev.comment));
          }

          const $chips = $("<div>").addClass("tag-list");
          $.each(rev.liked_departments || [], function (_, d) {
            $chips.append(
              $("<span>")
                .addClass("stat-tag")
                .append($("<i>").addClass("fa-solid fa-wand-magic-sparkles").attr("aria-hidden", "true"))
                .append($("<span>").text(d))
            );
          });
          $.each(rev.liked_crew || [], function (_, c) {
            $chips.append(
              $("<span>")
                .addClass("stat-tag")
                .append($("<i>").addClass("fa-solid fa-user-tie").attr("aria-hidden", "true"))
                .append($("<span>").text(c))
            );
          });
          if ($chips.children().length > 0) $body.append($chips);

          $card.append($body);
          $list.append($card);
        });
      } catch (err) {
        if (!$("#reviews-list").length) return;
        $list.empty();
        showBanner($topMsg, "error", err.message);
      }
    }

    $("#review-rating").on("input", function () {
      $("#review-rating-value").text(Number($(this).val()).toFixed(1) + " / 10");
    });

    $("#btn-cancel-review").on("click", function () {
      selectedMovie = null;
      $("#review-composer-section").prop("hidden", true);
      $("#movie-search-input").trigger("focus");
    });

    $("#movie-search-form").on("submit", async function (e) {
      e.preventDefault();
      clearMessages();
      $("#reviews-autocomplete-list").prop("hidden", true);
      const q = $.trim($("#movie-search-input").val());
      if (!q) {
        showBanner($topMsg, "error", "Enter a movie title to search.");
        return;
      }
      const $btn = $("#movie-search-btn");
      $btn.prop("disabled", true).find("span").text("Searching...");
      $("#movie-search-status").text('Searching TMDB for "' + q + '"...').prop("hidden", false);
      try {
        const data = await API.searchMovies(q, 1);
        if (!$("#reviews-list").length) return;
        drawSearchResults(data.results || []);
      } catch (err) {
        if (!$("#reviews-list").length) return;
        $("#movie-search-results").prop("hidden", true);
        $("#movie-search-status").prop("hidden", true);
        showBanner($topMsg, "error", err.message);
      } finally {
        if ($("#movie-search-btn").length) {
          $btn.prop("disabled", false).find("span").text("Search");
        }
      }
    });

    $("#review-form").on("submit", async function (e) {
      e.preventDefault();
      clearMessages();
      if (!currentUser || !currentUser.id) {
        showBanner($composerMsg, "error", "Please sign in before publishing a review.");
        return;
      }
      if (!selectedMovie) {
        showBanner($composerMsg, "error", "Select a movie first.");
        return;
      }
      const $btn = $("#btn-submit-review");
      $btn.prop("disabled", true).find("span").text("Publishing...");
      try {
        await API.createReview({
          user_id: currentUser.id,
          movie_id: selectedMovie.tmdb_id,
          movie_title: selectedMovie.title,
          release_year: selectedMovie.release_year || null,
          poster_url: selectedMovie.poster_url || null,
          genres: selectedMovie.genres || [],
          rating: Number($("#review-rating").val()),
          liked_departments: Array.from(selectedDepts),
          liked_crew: Array.from(selectedCrewMap.values()),
          liked_crew_ids: Array.from(selectedCrewMap.keys()),
          comment: $.trim($("#review-comment").val()),
        });
        if (!$("#reviews-list").length) return;
        const reviewedTitle = selectedMovie.title;
        selectedMovie = null;
        $("#review-composer-section").prop("hidden", true);
        showBanner($topMsg, "success", 'Your review for "' + reviewedTitle + '" has been published!');
        $topMsg[0].scrollIntoView({ behavior: "smooth", block: "nearest" });
        loadReviews();
      } catch (err) {
        if (!$("#reviews-list").length) return;
        showBanner($composerMsg, "error", err.message);
      } finally {
        if ($("#btn-submit-review").length) {
          $btn.prop("disabled", false).find("span").text("Publish Review");
        }
      }
    });

    $("#filter-all-reviews").on("click", function () {
      activeFilter = "all";
      $("#filter-all-reviews").addClass("active").attr("aria-selected", "true");
      $("#filter-my-reviews").removeClass("active").attr("aria-selected", "false");
      loadReviews();
    });

    $("#filter-my-reviews").on("click", function () {
      if (!currentUser || !currentUser.id) {
        showBanner($topMsg, "error", "Sign in to filter by your own reviews.");
        return;
      }
      activeFilter = "mine";
      $("#filter-my-reviews").addClass("active").attr("aria-selected", "true");
      $("#filter-all-reviews").removeClass("active").attr("aria-selected", "false");
      loadReviews();
    });

    setupAutocomplete($("#movie-search-input"), $("#reviews-autocomplete-list"), function (movie) {
      selectMovie(movie);
    });

    loadReviews();

    if (pendingReviewMovie) {
      const movieToReview = pendingReviewMovie;
      pendingReviewMovie = null;
      selectMovie(movieToReview);
    }
  }

  const $mainNav = $(".main-nav");
  const $appContent = $("#app-content");
  const $navLinks = $(".main-nav .nav-link[data-view]");
  const validViews = ["signin", "signup", "home", "browse", "watchlist", "reviews", "profile"];

  function resolveViewFromHash() {
    const raw = (window.location.hash || "").replace(/^#/, "").toLowerCase();
    if (!raw) {
      return loadUser() ? "home" : "signin";
    }
    return validViews.indexOf(raw) !== -1 ? raw : "home";
  }

  function navigate(view) {
    const nextHash = "#" + view;
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, "", nextHash);
    }
    renderView(view);
  }

  function renderView(view) {
    $(document).off("click.autocomplete");
    const isAuth = view === "signin" || view === "signup";
    $mainNav.prop("hidden", isAuth);
    $appContent.toggleClass("auth-panel", isAuth);

    $navLinks.each(function () {
      const $link = $(this);
      const isMatch = $link.attr("data-view") === view;
      $link.toggleClass("active", isMatch);
      if (isMatch) {
        $link.attr("aria-current", "page");
      } else {
        $link.removeAttr("aria-current");
      }
    });

    if (isAuth) {
      renderAuthView($appContent, view);
      announce("Switched to Sign In view.");
      return;
    }
    if (view === "home") {
      document.title = "Curtain Call — Home";
      renderHomeView($appContent);
      announce("Switched to Home recommendations view.");
      return;
    }
    if (view === "browse") {
      document.title = "Curtain Call — Browse";
      renderBrowseView($appContent);
      announce("Switched to Browse Movies view.");
      return;
    }
    if (view === "watchlist") {
      document.title = "Curtain Call — Watchlist";
      renderWatchlistView($appContent);
      announce("Switched to Watchlist view.");
      return;
    }
    if (view === "reviews") {
      document.title = "Curtain Call — Reviews";
      renderReviewsView($appContent);
      announce("Switched to Reviews view.");
      return;
    }
    if (view === "profile") {
      document.title = "Curtain Call — Profile";
      renderProfileView($appContent);
      announce("Switched to Profile view.");
    }
  }

  $navLinks.on("click", function (e) {
    e.preventDefault();
    navigate($(this).attr("data-view") || "home");
  });

  $(window).on("hashchange popstate", function () {
    renderView(resolveViewFromHash());
  });

  renderView(resolveViewFromHash());
});
